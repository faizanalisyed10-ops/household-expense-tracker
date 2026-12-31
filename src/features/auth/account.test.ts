import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { confirmation, projectConfig, submit } from './account.ts';

const url = 'https://example.supabase.co';
const key = 'sb_publishable_test';
const email = 'test@example.invalid';

test('only complete hosted public configuration enables accounts', () => {
  assert.equal(projectConfig().kind, 'missing');
  assert.equal(projectConfig(url, key).kind, 'configured');
  assert.equal(projectConfig(url, 'sb_secret_test').kind, 'invalid');
  assert.equal(projectConfig('http://example.supabase.co', key).kind, 'invalid');
  assert.equal(projectConfig(url).kind, 'invalid');
});

test('unconfirmed signup, sign-in, session restoration and local logout through the SDK', async () => {
  const saved = new Map<string, string>();
  const requests: string[] = [];
  const user = { id: 'user-a', email };
  function connect() {
    return createClient(url, key, {
      global: {
        fetch: async input => {
          const path = String(input).split('/auth/v1/')[1];
          requests.push(path);
          if (path === 'signup') return Response.json(user);
          if (path === 'token?grant_type=password') return Response.json({
            access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600, token_type: 'bearer', user,
          });
          if (path === 'logout?scope=local') return new Response(null, { status: 204 });
          return Response.json({ message: 'unexpected request' }, { status: 400 });
        },
      },
      auth: {
        autoRefreshToken: false, detectSessionInUrl: false,
        storage: {
          getItem: k => saved.get(k) ?? null,
          setItem: (k, v) => { saved.set(k, v); },
          removeItem: k => { saved.delete(k); },
        },
      },
    }).auth;
  }
  const auth = connect();
  assert.match(await submit(auth, 'register', email, 'short'), /8 characters/);
  assert.match(await submit(auth, 'register', email, 'example-password'), /do not match/);
  assert.match(await submit(auth, 'register', email, 'example-password', 'example-password '), /do not match/);
  assert.deepEqual(requests, []);
  assert.equal(await submit(auth, 'register', email, 'example-password', 'example-password'), confirmation);
  assert.equal((await auth.getSession()).data.session, null);
  assert.equal(await submit(auth, 'login', email, 'example-password'), '');
  const restored = connect();
  assert.equal((await restored.getSession()).data.session?.user.id, user.id);
  assert.equal(await submit(restored, 'logout'), '');
  assert.equal((await restored.getSession()).data.session, null);
  assert.deepEqual(requests, ['signup', 'token?grant_type=password', 'logout?scope=local']);
});

test('failed sign-in and logout never show raw errors or report success', async () => {
  const fail = async (): Promise<never> => { throw new Error('sensitive'); };
  const auth = { signUp: fail, signInWithPassword: fail, signOut: fail };
  for (const action of ['login', 'logout'] as const) {
    assert.match(await submit(auth, action, email, 'example-password'), /^Could not complete this request\. Please try again\.$/);
  }
});
