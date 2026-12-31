import { gemini } from './gemini.ts';
import { handle } from './handler.ts';

// The Expo workspace also typechecks this file without a Deno dependency.
declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

function env(key: string) {
  const value = Deno.env.get(key);
  if (!value) throw Error('Missing function configuration');
  return value;
}

function projectKey(keys: string, fallback: string) {
  const set = Deno.env.get(keys);
  return (set && JSON.parse(set).default) || env(fallback);
}

Deno.serve(async request => {
  try {
    return await handle(request, {
      url: env('SUPABASE_URL'),
      publishable: projectKey('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY'),
      secret: projectKey('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY'),
      extract: gemini(env('GEMINI_API_KEY'), Deno.env.get('GEMINI_MODEL')),
    });
  } catch {
    return new Response(null, { status: 503 });
  }
});
