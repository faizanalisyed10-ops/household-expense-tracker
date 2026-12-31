import type { SupabaseClient } from '@supabase/supabase-js';

export function projectConfig(url = '', key = '') {
  const endpoint = url.trim().replace(/\/$/, '');
  const publishable = key.trim();
  if (!endpoint && !publishable) return { kind: 'missing' } as const;
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(endpoint) ||
      !/^sb_publishable_[\w-]+$/.test(publishable)) {
    return { kind: 'invalid' } as const;
  }
  return { kind: 'configured', endpoint, publishable } as const;
}

type Auth = Pick<SupabaseClient['auth'], 'signInWithPassword' | 'signUp' | 'signOut'>;
export type Action = 'register' | 'login' | 'logout';
export const confirmation = 'Check your inbox for a confirmation link, then return here to sign in.';

export async function submit(auth: Auth, action: Action, address = '', password = '', repeated = '') {
  try {
    if (action === 'logout') {
      const { error } = await auth.signOut({ scope: 'local' });
      return error ? 'Could not sign out. Check your connection and retry.' : '';
    }
    const email = address.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
      return 'Enter a valid email address and password.';
    }
    if (action === 'register' && password.length < 8) return 'Use at least 8 characters.';
    if (action === 'register' && password !== repeated) return 'Passwords do not match. Enter the same password twice.';
    const { data, error } = action === 'register'
      ? await auth.signUp({ email, password })
      : await auth.signInWithPassword({ email, password });
    if (error?.status === 429) return 'Too many attempts. Please wait before trying again.';
    if (error?.code === 'email_not_confirmed') return 'Confirm your email before signing in.';
    if (error?.code === 'invalid_credentials') return 'Check your email and password.';
    if (error) return 'Could not continue. Check your connection and details, then retry.';
    return data.session ? '' : confirmation;
  } catch {
    return 'Could not complete this request. Please try again.';
  }
}
