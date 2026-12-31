import { VisionError, type Vision } from './gemini.ts';
import { bounded, checkImage, ImageError } from './image.ts';
import { discrepancies, improvedReading, validateExtraction } from './validation.ts';

type Config = { url: string; publishable: string; secret: string; extract: Vision };
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const reply = (state: string, status = 200, draft?: unknown, reason?: string) =>
  new Response(JSON.stringify({ state, draft, reason }, (key, value) =>
    key === 'purchaseTime' || key === 'receiptNumber' ? undefined : value), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

export async function handle(request: Request, config: Config, send = fetch) {
  const started = Date.now();
  if (request.method !== 'POST') return reply('invalid', 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization?.match(/^Bearer \S+$/i)) return reply('unauthorized', 401);
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(await bounded(request, 512)));
    if (typeof body?.receiptId !== 'string' || !uuid.test(body.receiptId) ||
        Object.keys(body).some(k => k !== 'receiptId' && k !== 'retry') ||
        (body.retry !== undefined && typeof body.retry !== 'boolean')) throw Error();
  } catch {
    return reply('invalid', 400);
  }

  const { url, publishable, secret, extract } = config;
  const userHeaders = { Authorization: authorization, apikey: publishable };
  async function rpc(name: string, args: object) {
    const headers = new Headers({ apikey: secret, 'Content-Type': 'application/json' });
    if (!secret.startsWith('sb_secret_')) headers.set('Authorization','Bearer ' + secret);
    const response = await send(url + '/rest/v1/rpc/' + name, {
      method: 'POST', headers, body: JSON.stringify(args), signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    if (!response.ok) throw Error('Unavailable');
    return response.json();
  }

  try {
    const user = await send(url + '/auth/v1/user', {
      headers: userHeaders, signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    if (!user.ok) return reply('unauthorized', 401);
    const actor = (await user.json()).id;
    if (typeof actor !== 'string' || !uuid.test(actor)) return reply('unauthorized', 401);
    const target = body.receiptId;
    const claim = await rpc('claim_extraction', { actor, target, retry: body.retry === true });
    if (claim.state === 'ready') return reply('ready', 200, claim.draft);
    if (['failed','processing','confirmed','limited'].includes(claim.state)) return reply(claim.state);
    if (claim.state !== 'claimed') return reply('unavailable', 503);

    let payload = null;
    let stage = 'storage';
    let reason: string | undefined;
    try {
      // Use the caller's token so Storage RLS applies even after a successful claim.
      const image = await send(url + '/storage/v1/object/authenticated/receipts/' + claim.path, {
        headers: userHeaders, signal: AbortSignal.timeout(10000), redirect: 'error',
      });
      if (!image.ok) throw Error('Image unavailable');
      const bytes = await bounded(image, 10 * 1024 * 1024);
      stage = 'image';
      const still = checkImage(bytes, claim.mime);
      stage = 'provider';
      const reading = await extract(still, claim.mime);
      stage = 'unreadable';
      payload = validateExtraction(reading);
      const problems = discrepancies(payload);
      if (problems.length && Date.now() - started < 37000) {
        try {
          // Recheck caller access before sending the still a second time.
          const check = await send(url + '/rest/v1/rpc/receipt_history?select=id&id=eq.' + target, {
            method: 'POST', headers: { ...userHeaders, 'Content-Type':'application/json' },
            body: JSON.stringify({ h: claim.path.split('/')[0] }), redirect:'error', signal:AbortSignal.timeout(3000),
          });
          if (check.ok && (await check.json())?.[0]?.id === target) {
            const timeout = Math.min(16000, 44000 - (Date.now() - started));
            if (timeout >= 4000) {
              const second = validateExtraction(await extract(still, claim.mime, { focus: problems.join(', '), timeout }));
              const improved = improvedReading(payload, second);
              payload = { ...(improved ? second : payload), rechecked: improved ? 'corrected' : 'review' };
            }
          }
        } catch {
          // Keep the validated first reading even if the optional recheck fails.
        }
      }
    } catch (error) {
      // Only our own codes are safe to log. Exceptions may contain image data or keys.
      reason = error instanceof VisionError || error instanceof ImageError ? error.reason : stage;
      console.warn('extract-receipt failed', reason);
    }
    const accepted = await rpc('finish_extraction', { actor, target, ticket: claim.token, payload });
    if (accepted !== true) return reply('unavailable', 409);
    return payload ? reply('ready', 200, payload) : reply('failed', 200, undefined, reason);
  } catch {
    return reply('unavailable', 503);
  }
}
