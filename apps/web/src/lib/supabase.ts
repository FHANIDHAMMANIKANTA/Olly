import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const metaEnv = (import.meta as unknown as { env?: Record<string, string> }).env;
const ENV_SUPABASE_URL = metaEnv?.VITE_SUPABASE_URL?.trim() || '';
const ENV_SUPABASE_KEY = metaEnv?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || '';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function getSupabaseClient(runtimeConfig?: {
  url?: string | null;
  publishableKey?: string | null;
}): SupabaseClient | null {
  const url = (runtimeConfig?.url || ENV_SUPABASE_URL).trim();
  const key = (runtimeConfig?.publishableKey || ENV_SUPABASE_KEY).trim();
  if (!url || !key) return null;

  const cacheId = `${url}|${key}`;
  if (cachedClient && cachedKey === cacheId) {
    return cachedClient;
  }

  cachedClient = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedKey = cacheId;
  return cachedClient;
}

export async function checkSupabaseGoogleEnabled(runtimeConfig?: {
  url?: string | null;
  publishableKey?: string | null;
}): Promise<boolean | null> {
  const url = (runtimeConfig?.url || ENV_SUPABASE_URL).trim().replace(/\/$/, '');
  const key = (runtimeConfig?.publishableKey || ENV_SUPABASE_KEY).trim();
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: key },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { external?: { google?: boolean } };
    return Boolean(data.external?.google);
  } catch {
    return null;
  }
}
