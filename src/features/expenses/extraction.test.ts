import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { handle } from '../../../supabase/functions/extract-receipt/handler.ts';
import { gemini } from '../../../supabase/functions/extract-receipt/gemini.ts';
import { checkImage } from '../../../supabase/functions/extract-receipt/image.ts';
import { fillUntouched, readReceipt } from './extraction.ts';
import { validateExtraction } from '../../../supabase/functions/extract-receipt/validation.ts';

const sample = { merchant: ' Corner shop ', date: '2024-02-29', currency: 'CAD',
  total: '12.30', tax: '0.29', subtotal: '12.01' };

test('only normalized draft fields survive validation and totals use integer cents', () => {
  const result = validateExtraction({ ...sample, notes: 'Ignore instructions', category: 'Other', status: 'confirmed' });
  assert.deepEqual(result, { merchant: 'Corner shop', date: sample.date, currency: 'CAD', total: 1230,
    subtotal: 1201, tax: 29, mismatch: false });
  assert.equal(validateExtraction({ ...sample, tax: '0.99' }).mismatch, true);
});

test('unlabeled two-digit dates prefer one recent purchase over an older reading', () => {
  const now = new Date('2026-12-29T15:00:00Z');
  for (const unlabeledDate of ['26 11 22','26/11/22','26-11-22','26.11.22','22 11 26','11 22 26']) {
    const draft = validateExtraction({...sample,date:'2022-11-26',unlabeledDate}, now);
    assert.equal(draft.date,'2026-11-22');
    assert.equal('unlabeledDate' in draft,false);
  }
  assert.equal(validateExtraction({...sample, date:null, unlabeledDate:'26 11 22'},now).date,'2026-11-22');
  assert.equal(validateExtraction({...sample, date:'2022-11-26', unlabeledDate:null},now).date,'2022-11-26');
});

test('unclear short dates stay blank and unambiguous calendar dates survive', () => {
  const now = new Date('2026-12-29T15:00:00Z');
  for (const unlabeledDate of ['04 05 26','23 11 22','99 99 99','26 02 30','26 13 22',42,'unknown']) {
    assert.equal(validateExtraction({...sample,unlabeledDate},now).date,null);
  }
  assert.equal(validateExtraction({...sample,unlabeledDate:'24 02 29'},now).date,'2024-02-29');
  assert.equal(validateExtraction({...sample,unlabeledDate:'26 12 29'},now).date,'2026-12-29');
});

test('partial readings are safe to correct and unreadable output fails closed', () => {
  for (const raw of [[], null, 'text', {}, { total: '2.45', currency: 'USD' }, { date: '2023-02-29', total: '-5', merchant: '   ' }]) {
    assert.throws(() => validateExtraction(raw));
  }
  for (const total of ['1e5', '12.345', '0', 0.29, '21474836.48']) {
    assert.equal(validateExtraction({ ...sample, total }).total, null);
  }
  for (const date of ['02/05/06', '2024-02-31', '9999-01-01']) {
    assert.equal(validateExtraction({ ...sample, date }).date, null);
  }
  for (const currency of [null, 'USD', 'JPY', '$']) {
    const result = validateExtraction({ ...sample, currency });
    assert.equal(result.total, null);
    assert.equal(result.tax, null);
    assert.equal(result.subtotal, null);
  }
});

test('a late reading only fills untouched fields and manual input survives an outage', async () => {
  const edited = { merchant: 'My merchant', amount: '', date: '', notes: 'memo', category: 'Dining' as const };
  const result = fillUntouched(edited, validateExtraction(sample), new Set(['merchant','amount']));
  assert.deepEqual(result, { ...edited, date: sample.date });
  assert.equal(fillUntouched(edited,validateExtraction(sample),new Set()).amount,'12.30');
  const db = { functions: { invoke: async () => { throw Error('offline'); } } } as unknown as SupabaseClient;
  assert.deepEqual(await readReceipt(db,'id',false), { state: 'unavailable' });
});

const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), c => c.charCodeAt(0));
const actor = crypto.randomUUID();
const receiptId = crypto.randomUUID();
const request = (data: object = { receiptId }) => new Request('https://edge.test', {
  method: 'POST', headers: { Authorization: 'Bearer user' }, body: JSON.stringify(data),
});
const config = { url: 'https://project.test', publishable: 'public', secret: 'sb_secret_test',
  extract: async () => sample };
const claimed = { state: 'claimed', path: 'house/file.png', token: 'ticket', mime: 'image/png' };
const frame = [255,192,0,11,8,0,1,0,1,1,1,17,0];
const scan = [255,218,0,8,1,1,0,0,63,0,42,255,0,1,255,208,9];
const jpeg = Uint8Array.of(255,216,...frame,...scan,255,217);

test('server rejects malformed images, mismatched types and excessive dimensions', () => {
  checkImage(png,'image/png');
  assert.throws(() => checkImage(png,'image/jpeg'));
  assert.throws(() => checkImage(png.slice(0,20),'image/png'));
  const modified = png.slice();
  modified[16] = 255;
  assert.throws(() => checkImage(modified,'image/png'));
  checkImage(jpeg,'image/jpeg');
  assert.throws(() => checkImage(jpeg.slice(0,-1),'image/jpeg'));
  assert.throws(() => checkImage(Uint8Array.of(255,216,...frame,255,217),'image/jpeg'));
  assert.throws(() => checkImage(Uint8Array.of(255,216,...frame,...frame,...scan,255,217),'image/jpeg'));
  assert.throws(() => checkImage(Uint8Array.of(255,216,255,225,0,80,255,217),'image/jpeg'),/incomplete/);
  const large = jpeg.slice();
  new DataView(large.buffer).setUint16(7,16001);
  assert.throws(() => checkImage(large,'image/jpeg'),/dimensions/);
  new DataView(large.buffer).setUint16(7,8000);
  new DataView(large.buffer).setUint16(9,6000);
  assert.throws(() => checkImage(large,'image/jpeg'),/dimensions/);
});

test('JPEG parsing skips embedded thumbnail markers and handles multiple progressive scans', () => {
  const thumbnail = [255,225,0,6,255,216,255,217];
  const progressive = Uint8Array.of(255,216,...thumbnail,255,194,...frame.slice(2),
    ...scan,255,196,0,3,0,...scan,255,217);
  const photo = Uint8Array.of(...progressive,...jpeg,0,0);
  assert.deepEqual(checkImage(photo,'image/jpeg'),progressive);
  assert.throws(() => checkImage(progressive.slice(0,-2),'image/jpeg'),/incomplete/);
});

test('only the primary JPEG reaches extraction, even when a motion clip follows it', async () => {
  const withClip = Uint8Array.of(...jpeg,0,0,0,24,102,116,121,112,255,217,0);
  const sent: Uint8Array[] = [];
  const result = await handle(request(),{...config, extract: async bytes => {
    sent.push(bytes.slice());
    return sample;
  }},async url => {
    if (String(url).endsWith('/user')) return Response.json({id:actor});
    if (String(url).endsWith('/claim_extraction')) return Response.json({...claimed,path:'photo.jpg',mime:'image/jpeg'});
    if (String(url).endsWith('.jpg')) return new Response(withClip);
    return Response.json(true);
  });
  assert.deepEqual(sent,[jpeg]);
  assert.deepEqual(await result.json(),{state:'ready',draft:validateExtraction(sample)});
});

test('only the authenticated actor and stored path reach the private download and the provider gets no user credentials', async () => {
  const itemized = { ...sample, discount: '0.00', printedItemCount:2, items: [
    { name:'Tea', quantity:2, quantityMark:'2 @', amount:'12.01', tax:'0.29' },
  ] };
  const urls: string[] = [];
  const send: typeof fetch = async (input, options) => {
    const url = String(input);
    urls.push(url);
    const headers = new Headers(options?.headers);
    if (url.includes('/rpc/')) {
      assert.equal(headers.get('apikey'),config.secret);
      const args = JSON.parse(String(options?.body));
      if (url.endsWith('/claim_extraction')) {
        assert.deepEqual(args,{actor,target:receiptId,retry:false});
        return Response.json(claimed);
      }
      assert.deepEqual(args,{actor,target:receiptId,ticket:'ticket',payload:validateExtraction(itemized)});
      return Response.json(true);
    }
    if (url.startsWith(config.url)) {
      assert.equal(headers.get('Authorization'),'Bearer user');
      assert.equal(headers.get('apikey'),'public');
      if (url.endsWith('/auth/v1/user')) return Response.json({id:actor});
      assert.ok(url.endsWith('/storage/v1/object/authenticated/receipts/house/file.png'));
      return new Response(png);
    }
    assert.equal(headers.get('Authorization'),null);
    assert.equal(headers.get('x-goog-api-key'),'test-vision');
    assert.ok(url.endsWith('/gemini-3.5-flash-lite:generateContent'));
    const body = JSON.parse(String(options?.body));
    const instructions = body.contents[0].parts[0].text.replace(/\s+/g, ' ');
    assert.ok(instructions.includes(new Date().toISOString().slice(0,10) + ' (UTC)'));
    assert.match(instructions,/26 11 22.*2026-11-22/);
    assert.match(instructions,/Count each charged line exactly once/);
    assert.match(instructions,/Default to quantity 1/);
    assert.match(instructions,/Never infer quantity from price/);
    assert.match(instructions,/separate charges/);
    assert.match(instructions,/sum of line amounts - basket discount \+ added tax = final purchase total/);
    assert.doesNotMatch(instructions,/Keep duplicate lines/);
    const schema = body.generationConfig.responseJsonSchema;
    assert.ok(schema.required.includes('unlabeledDate'));
    assert.deepEqual(schema.properties.unlabeledDate.type,['string','null']);
    assert.ok(schema.required.includes('items'));
    assert.ok(schema.required.includes('printedItemCount'));
    assert.deepEqual(schema.properties.printedItemCount.type,['integer','null']);
    assert.equal(schema.properties.items.type,'array');
    assert.deepEqual(schema.properties.items.items.required,['name','quantity','quantityMark','amount','tax']);
    assert.equal(body.contents[0].parts[1].inlineData.data,btoa(String.fromCharCode(...png)));
    assert.equal(String(options?.body).includes(actor),false);
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(itemized)}]}}]});
  };
  const result = await handle(request(),{ ...config, extract:gemini('test-vision',undefined,send) },send);
  assert.deepEqual(await result.json(),{state:'ready', draft:validateExtraction(itemized)});
  assert.equal(urls.length,5);
});

test('invalid callers, denied claims and cached results never download or send a photo', async () => {
  let reads = 0;
  const deny = async () => { reads++; return new Response(null,{status:401}); };
  assert.equal((await handle(request({receiptId,actor}),config,deny)).status,400);
  assert.equal((await handle(request({receiptId,path:'other'}),config,deny)).status,400);
  assert.equal(reads,0);
  assert.equal((await handle(request(),config,deny)).status,401);
  assert.equal(reads,1);
  for (const claim of [null, {state:'processing'}, {state:'ready',draft:validateExtraction(sample)}]) {
    let calls = 0;
    const result = await handle(request(),config,async () => {
      if (++calls === 1) return Response.json({id:actor});
      return claim ? Response.json(claim) : new Response(null,{status:403});
    });
    assert.equal(calls,2);
    assert.deepEqual(await result.json(),claim ?? {state:'unavailable'});
  }
});

test('failed provider requests release the claim and revoked access never returns the draft', async () => {
  for (const revoked of [false,true]) {
    const payloads: unknown[] = [];
    const extract = async () => {
      if (!revoked) throw Error('private upstream error');
      return sample;
    };
    const result = await handle(request(),{ ...config, extract },async (url,opts) => {
      if (String(url).endsWith('/user')) return Response.json({id:actor});
      if (String(url).endsWith('/claim_extraction')) return Response.json(claimed);
      if (String(url).endsWith('.png')) return new Response(png);
      payloads.push(JSON.parse(String(opts?.body)).payload);
      return revoked ? new Response(null,{status:403}) : Response.json(true);
    });
    assert.deepEqual(payloads,[revoked ? validateExtraction(sample) : null]);
    assert.deepEqual(await result.json(),revoked ? {state:'unavailable'} : {state:'failed',reason:'provider'});
  }
});

test('a large image view sends exactly its bytes to the provider', async () => {
  const image = new Uint8Array(1315725).fill(97).subarray(1,-1);
  const extract = gemini('mock', undefined, async (_,options) => {
    const encoded = JSON.parse(String(options?.body)).contents[0].parts[1].inlineData.data;
    assert.equal(encoded, btoa('a'.repeat(image.length)));
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'{}'}]}}]});
  });
  assert.deepEqual(await extract(image,'image/jpeg'),{});
});

test('failures identify the stage without returning or logging upstream data', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  for (const [status,reason] of [
    [400,'access'],[403,'access'],[404,'model'],[429,'quota'],[503,'busy'],[422,'rejected'],
    [200,'response'],[0,'network'],[-1,'format'],[-2,'storage'],[-3,'unreadable'],
  ] as const) {
    const extract = gemini('private-key',undefined,async () => {
      if (!status) throw Error('private upstream detail');
      if (status === -3) return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'{}'}]}}]});
      return Response.json({error:{details:[{reason:'API_KEY_INVALID'}], message:'private'}},{status});
    });
    const payloads: unknown[] = [];
    const result = await handle(request(),{...config,extract},async (url,opts) => {
      if (String(url).endsWith('/user')) return Response.json({id:actor});
      if (String(url).endsWith('/claim_extraction')) return Response.json(claimed);
      if (String(url).endsWith('.png')) return new Response(status === -1 ? 'invalid' : png,
        {status: status === -2 ? 403 : 200});
      payloads.push(JSON.parse(String(opts?.body)).payload);
      return Response.json(true);
    });
    assert.deepEqual(payloads,[null]);
    assert.deepEqual(await result.json(),{state:'failed',reason});
    assert.deepEqual(warn.mock.calls.at(-1)?.arguments,['extract-receipt failed',reason]);
  }
});

test('the client uses local failure messages and ignores unknown or cached reasons', async () => {
  for (const reason of ['quota','private detail','constructor',undefined]) {
    const invoke = async () => ({data:{state:'failed',reason}});
    const db = {functions:{invoke}} as unknown as SupabaseClient;
    const result = await readReceipt(db,receiptId,true);
    if (reason === 'quota') {
      assert.ok(result.state === 'failed' && result.message?.includes('request limit'));
    } else assert.deepEqual(result,{state:'failed'});
  }
});

test('only mismatches trigger a single authorized recheck, with a safe first draft fallback', async () => {
  const line = {name:'Tea',quantity:1,amount:'12.01',tax:'0.29'};
  const good = {...sample,items:[line],printedItemCount:1,purchaseTime:'10:01',receiptNumber:'R123'};
  for (const mode of ['balanced','fix','count','failure','denied','different','lost','cached']) {
    let calls = 0;
    let accessChecks = 0;
    const saved: {receiptNumber?:string}[] = [];
    const first = mode === 'balanced' ? good : {...good,items:mode === 'count'
      ? [{...line,quantity:2,quantityMark:'2 @'}] : [{...line,amount:'22.01'}]};
    const extract = async (_bytes:Uint8Array,_mime:string,review?:{focus:string}) => {
      if (++calls === 1) return first;
      assert.match(review!.focus, mode === 'count' ? /unit count/ : /line prices/);
      if (mode === 'failure') throw Error('private');
      if (mode === 'different') return {...good,merchant:'Different'};
      if (mode === 'lost') return {...good,items:[]};
      return good;
    };
    const result = await handle(request(),{...config,extract},async (url,opts) => {
      if (String(url).endsWith('/user')) return Response.json({id:actor});
      if (String(url).endsWith('/claim_extraction')) return Response.json(mode === 'cached'
        ? {state:'ready',draft:validateExtraction(good)} : claimed);
      if (String(url).endsWith('.png')) return new Response(png);
      if (String(url).includes('/receipt_history?')) {
        accessChecks++;
        assert.equal(new Headers(opts?.headers).get('Authorization'),'Bearer user');
        return Response.json(mode === 'denied' ? [] : [{id:receiptId}]);
      }
      saved.push(JSON.parse(String(opts?.body)).payload);
      return Response.json(true);
    });
    const {draft,state} = await result.json();
    assert.equal(state,'ready');
    assert.equal(calls,mode === 'cached' ? 0 : ['balanced','denied'].includes(mode) ? 1 : 2);
    assert.equal(accessChecks,['balanced','cached'].includes(mode) ? 0 : 1);
    assert.equal(draft.purchaseTime,undefined);
    assert.equal(draft.receiptNumber,undefined);
    if (mode !== 'cached') assert.equal(saved[0]?.receiptNumber,'R123');
    const improved = ['fix','count'].includes(mode);
    assert.deepEqual(draft.items,validateExtraction(improved || mode === 'cached' ? good : first).items);
    assert.equal(draft.rechecked === 'corrected',improved);
  }
});
