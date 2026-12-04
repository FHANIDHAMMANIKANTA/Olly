import {
  createAdminClient,
  resolveEnv,
  verifyAuth,
} from '@supabase/server/core';
import type { SupabaseClient, User as SupabaseUser } from '@supabase/supabase-js';
import { env } from '../config/env.js';

let cachedAdminClient: SupabaseClient | null = null;
let missingTableWarned = false;
let cachedProviderCheck: {
  checkedAt: number;
  googleEnabled: boolean;
  emailEnabled: boolean;
} | null = null;

function getSupabaseServerEnvOverrides() {
  if (!env.SUPABASE_URL) return undefined;
  let jwksUrl: URL | undefined;
  if (env.SUPABASE_JWKS_URL) {
    try {
      jwksUrl = new URL(env.SUPABASE_JWKS_URL);
    } catch {
      jwksUrl = undefined;
    }
  }
  return {
    url: env.SUPABASE_URL,
    ...(env.SUPABASE_PUBLISHABLE_KEY
      ? { publishableKeys: { default: env.SUPABASE_PUBLISHABLE_KEY } }
      : {}),
    ...(env.SUPABASE_SECRET_KEY
      ? { secretKeys: { default: env.SUPABASE_SECRET_KEY } }
      : {}),
    ...(jwksUrl ? { jwks: jwksUrl } : {}),
  };
}

export function isSupabaseConfigured(): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SECRET_KEY);
}

export function isSupabaseClientConfigured(): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY);
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || env.NODE_ENV === 'test') return null;
  if (cachedAdminClient) return cachedAdminClient;

  try {
    const resolved = resolveEnv(getSupabaseServerEnvOverrides());
    if (resolved.error) return null;
    cachedAdminClient = createAdminClient({ env: resolved.data });
    return cachedAdminClient;
  } catch {
    return null;
  }
}

export async function getSupabaseAuthSettings(): Promise<{
  googleEnabled: boolean;
  emailEnabled: boolean;
}> {
  if (!isSupabaseClientConfigured()) {
    return { googleEnabled: false, emailEnabled: false };
  }
  const now = Date.now();
  if (cachedProviderCheck && now - cachedProviderCheck.checkedAt < 30_000) {
    return {
      googleEnabled: cachedProviderCheck.googleEnabled,
      emailEnabled: cachedProviderCheck.emailEnabled,
    };
  }
  try {
    const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/settings`, {
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      return { googleEnabled: false, emailEnabled: true };
    }
    const data = (await res.json()) as {
      external?: { google?: boolean; email?: boolean };
    };
    cachedProviderCheck = {
      checkedAt: now,
      googleEnabled: Boolean(data.external?.google),
      emailEnabled: data.external?.email !== false,
    };
    return {
      googleEnabled: cachedProviderCheck.googleEnabled,
      emailEnabled: cachedProviderCheck.emailEnabled,
    };
  } catch {
    return { googleEnabled: false, emailEnabled: true };
  }
}

export interface VerifiedSupabaseIdentity {
  supabaseUserId: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  avatarUrl: string | null;
  provider: string;
}

export async function verifySupabaseAccessToken(
  accessToken: string
): Promise<VerifiedSupabaseIdentity> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured on the Olly API server.');
  }

  const overrides = getSupabaseServerEnvOverrides();
  const req = new Request(`${env.API_URL.replace(/\/$/, '')}/api/auth/supabase`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const authRes = await verifyAuth(req, {
    auth: 'user',
    env: overrides,
  });

  if (authRes.error || !authRes.data.userClaims) {
    throw new Error(authRes.error?.message || 'Invalid or expired Supabase session token.');
  }

  const claims = authRes.data.userClaims;
  const admin = getSupabaseAdmin();
  let fullUser: SupabaseUser | null = null;
  if (admin) {
    const { data } = await admin.auth.admin.getUserById(claims.id);
    fullUser = data.user || null;
  }

  const meta = (fullUser?.user_metadata || claims.userMetadata || {}) as Record<string, unknown>;
  const appMeta = (fullUser?.app_metadata || claims.appMetadata || {}) as Record<string, unknown>;
  const email = (fullUser?.email || claims.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Supabase account does not contain a valid email address.');
  }

  const fullNameRaw =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    email.split('@')[0];

  const avatarUrl =
    (typeof meta.avatar_url === 'string' && meta.avatar_url) ||
    (typeof meta.picture === 'string' && meta.picture) ||
    null;

  const provider =
    (typeof appMeta.provider === 'string' && appMeta.provider) || 'supabase';

  return {
    supabaseUserId: claims.id,
    email,
    emailVerified: Boolean(fullUser?.email_confirmed_at || meta.email_verified !== false),
    fullName: fullNameRaw.trim(),
    avatarUrl,
    provider,
  };
}

export async function syncSupabaseAuthUser(input: {
  email: string;
  password?: string;
  fullName: string;
  emailConfirm?: boolean;
}): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  try {
    await admin.auth.admin.createUser({
      email: input.email.toLowerCase(),
      ...(input.password ? { password: input.password } : {}),
      email_confirm: input.emailConfirm ?? true,
      user_metadata: {
        full_name: input.fullName,
      },
    });
  } catch {
    // Ignore duplicate user / rate-limit errors so local/primary auth never breaks
  }
}

function handleDatastoreError(error: { code?: string; message?: string } | null) {
  if (!error) return;
  if (
    (error.code === '42P01' || error.code === 'PGRST205') &&
    !missingTableWarned
  ) {
    missingTableWarned = true;
    console.info(
      '[Supabase Datastore] Optional sync tables not created yet. Run infra/supabase-datastore.sql in Supabase SQL Editor to enable mirror sync.'
    );
  }
}

export async function syncUserToSupabaseDatastore(user: {
  id: string;
  email: string;
  fullName: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  oauthProvider?: string | null;
  emailVerified: boolean;
}): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  try {
    const { error } = await admin.from('olly_users').upsert(
      {
        id: user.id,
        email: user.email,
        full_name: user.fullName,
        display_name: user.displayName || user.fullName.split(' ')[0],
        avatar_url: user.avatarUrl || null,
        auth_provider: user.oauthProvider || 'email',
        email_verified: user.emailVerified,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    handleDatastoreError(error);
  } catch {
    // Non-fatal mirror sync
  }
}

export async function syncWorkspaceToSupabaseDatastore(workspace: {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  country?: string | null;
  ownerId: string;
}): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  try {
    const { error } = await admin.from('olly_workspaces').upsert(
      {
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        description: workspace.description || null,
        country: workspace.country || null,
        owner_id: workspace.ownerId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    handleDatastoreError(error);
  } catch {
    // Non-fatal mirror sync
  }
}

export async function syncMemberToSupabaseDatastore(member: {
  id: string;
  workspaceId: string;
  userId: string;
  email: string;
  fullName: string;
  roleName: string;
  department?: string | null;
  isDeactivated?: boolean;
}): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  try {
    const { error } = await admin.from('olly_workspace_members').upsert(
      {
        id: member.id,
        workspace_id: member.workspaceId,
        user_id: member.userId,
        email: member.email,
        full_name: member.fullName,
        role_name: member.roleName,
        department: member.department || null,
        is_deactivated: Boolean(member.isDeactivated),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    handleDatastoreError(error);
  } catch {
    // Non-fatal mirror sync
  }
}

export async function listSupabaseDatastoreItems(workspaceId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { configured: false, tableReady: false, items: [] as Array<Record<string, unknown>> };
  }
  const { data, error } = await admin
    .from('olly_team_datastore')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false });

  if (error) {
    handleDatastoreError(error);
    return { configured: true, tableReady: false, items: [] as Array<Record<string, unknown>> };
  }
  return { configured: true, tableReady: true, items: data || [] };
}

export async function upsertSupabaseDatastoreItem(input: {
  workspaceId: string;
  key: string;
  category: string;
  payload: Record<string, unknown>;
  updatedBy: string;
}) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error('Supabase datastore is not configured on the server.');
  }
  const { data, error } = await admin
    .from('olly_team_datastore')
    .upsert(
      {
        workspace_id: input.workspaceId,
        item_key: input.key,
        category: input.category,
        payload: input.payload,
        updated_by: input.updatedBy,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'workspace_id,item_key' }
    )
    .select()
    .single();

  if (error) {
    handleDatastoreError(error);
    throw new Error(error.message || 'Failed to save record in Supabase datastore');
  }
  return data;
}
