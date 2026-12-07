import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Megaphone,
  Shield,
  ShieldCheck,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { Button, Card, Input, useToast } from '@/components/ui/Primitives';
import { API_ORIGIN, apiRequest, appPath, appUrl, setAccessToken } from '@/lib/api';
import {
  createGoogleNoncePair,
  ENV_GOOGLE_CLIENT_ID,
  loadGoogleGsi,
} from '@/lib/googleGsi';
import { checkSupabaseGoogleEnabled, getSupabaseClient } from '@/lib/supabase';
import { useAuthStore, type UserProfile, type WorkspaceSummary } from '@/stores/authStore';

function getPasswordStrength(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return score;
}

interface OAuthProvidersResponse {
  google?: {
    configured: boolean;
    clientId?: string | null;
    callbackUrl?: string;
  };
  supabase?: {
    configured: boolean;
    clientConfigured: boolean;
    url?: string | null;
    publishableKey?: string | null;
    googleEnabled?: boolean;
    emailEnabled?: boolean;
  };
}

function GoogleAuthSection({
  inviteToken,
  onError,
  variant = 'default',
}: {
  inviteToken: string | null;
  onError: (msg: string) => void;
  variant?: 'default' | 'compact-grid';
}) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [providers, setProviders] = useState<OAuthProvidersResponse | null>(null);
  const [apiMissing, setApiMissing] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);
  const gsiContainerRef = useRef<HTMLDivElement | null>(null);
  const providersRef = useRef<OAuthProvidersResponse | null>(null);
  providersRef.current = providers;

  useEffect(() => {
    let cancelled = false;
    const isLocalHost =
      typeof window !== 'undefined' &&
      ['localhost', '127.0.0.1'].includes(window.location.hostname);

    apiRequest<OAuthProvidersResponse>('/auth/oauth/providers', { workspaceId: null })
      .then((res) => {
        if (cancelled) return;
        setProviders(res);
        setApiMissing(false);
        if (res.supabase?.url && res.supabase?.publishableKey) {
          getSupabaseClient({
            url: res.supabase.url,
            publishableKey: res.supabase.publishableKey,
          });
        }
      })
      .catch(() => {
        if (cancelled) return;
        setProviders(null);
        if (!API_ORIGIN && !isLocalHost) {
          setApiMissing(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveGoogleClientId =
    ENV_GOOGLE_CLIENT_ID || providers?.google?.clientId || '';

  useEffect(() => {
    if (!effectiveGoogleClientId) return;
    let cancelled = false;

    async function initGsi() {
      const [gsi, noncePair] = await Promise.all([
        loadGoogleGsi(),
        createGoogleNoncePair(),
      ]);
      if (cancelled || !gsi || !gsiContainerRef.current) return;

      gsi.initialize({
        client_id: effectiveGoogleClientId,
        nonce: noncePair.hashedNonce,
        ux_mode: 'popup',
        callback: (response) => {
          if (!response.credential) {
            onError('Google Sign-In did not return a credential.');
            return;
          }
          const credential = response.credential;
          void (async () => {
            try {
              const supabase = getSupabaseClient(providersRef.current?.supabase);
              let sessionRes: {
                user: UserProfile;
                workspaces: WorkspaceSummary[];
                accessToken: string;
              } | null = null;

              if (supabase) {
                const supaRes = await supabase.auth
                  .signInWithIdToken({
                    provider: 'google',
                    token: credential,
                    ...(noncePair.rawNonce ? { nonce: noncePair.rawNonce } : {}),
                  })
                  .catch(() => null);
                const supaToken = supaRes?.data?.session?.access_token;
                if (supaToken) {
                  sessionRes = await apiRequest<{
                    user: UserProfile;
                    workspaces: WorkspaceSummary[];
                    accessToken: string;
                  }>('/auth/supabase', {
                    method: 'POST',
                    workspaceId: null,
                    body: JSON.stringify({ accessToken: supaToken, inviteToken }),
                  });
                }
              }

              if (!sessionRes) {
                sessionRes = await apiRequest<{
                  user: UserProfile;
                  workspaces: WorkspaceSummary[];
                  accessToken: string;
                }>('/auth/google/id-token', {
                  method: 'POST',
                  workspaceId: null,
                  body: JSON.stringify({ idToken: credential, inviteToken }),
                });
              }

              setSession(sessionRes.user, sessionRes.workspaces, sessionRes.accessToken);
              toast('Signed in with Google', 'success');
              navigate('/app');
            } catch (err: unknown) {
              onError((err as { message?: string })?.message || 'Google Sign-In failed');
            }
          })();
        },
      });

      gsiContainerRef.current.innerHTML = '';
      gsi.renderButton(gsiContainerRef.current, {
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        width: 360,
      });
      setGsiReady(true);
    }

    void initGsi();
    return () => {
      cancelled = true;
    };
  }, [effectiveGoogleClientId, inviteToken, navigate, onError, setSession, toast]);

  async function handleGoogleContinue() {
    if (providers?.google?.configured) {
      const startUrl = new URL(`${API_ORIGIN}/api/auth/oauth/google`, window.location.origin);
      startUrl.searchParams.set('redirect', appUrl('/oauth/callback'));
      if (inviteToken) startUrl.searchParams.set('invite', inviteToken);
      window.location.href = startUrl.toString();
      return;
    }

    const supabase = getSupabaseClient(providers?.supabase);
    if (supabase) {
      const liveGoogleEnabled =
        providers?.supabase?.googleEnabled ??
        (await checkSupabaseGoogleEnabled(providers?.supabase));
      if (liveGoogleEnabled === false) {
        onError(
          `Enable the Google provider in Supabase Dashboard -> Authentication -> Sign In / Providers -> Google, and add Redirect URL: ${appUrl('/oauth/callback')}`
        );
        return;
      }
      const redirectTo = inviteToken
        ? appUrl(`/oauth/callback?invite=${encodeURIComponent(inviteToken)}`)
        : appUrl('/oauth/callback');
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) {
        onError(error.message || 'Google Sign-In via Supabase failed');
      }
      return;
    }

    if (apiMissing) {
      onError(
        'Backend API is not connected to this static site yet. Deploy Olly API (e.g. via render.yaml), set VITE_API_URL in GitHub Actions Variables, and re-run Deploy Web to GitHub Pages.'
      );
      return;
    }

    onError(
      `Google Sign-In needs Supabase Google Auth enabled or GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET configured${
        providers?.google?.callbackUrl
          ? ` (Authorized redirect URI: ${providers.google.callbackUrl})`
          : ''
      }.`
    );
  }

  async function handleSupabaseProvider(provider: 'github' | 'azure', label: string) {
    const supabase = getSupabaseClient(providers?.supabase);
    if (!supabase) {
      onError(`${label} Sign-In requires Supabase Auth configuration.`);
      return;
    }
    const redirectTo = inviteToken
      ? appUrl(`/oauth/callback?invite=${encodeURIComponent(inviteToken)}`)
      : appUrl('/oauth/callback');
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo },
    });
    if (error) {
      onError(error.message || `${label} Sign-In is not enabled on Supabase yet.`);
    }
  }

  const googleGlyph = (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
      />
    </svg>
  );

  if (variant === 'compact-grid') {
    return (
      <div className="space-y-3.5">
        <div className="relative flex items-center">
          <div className="flex-grow border-t border-slate-200" />
          <span className="px-3 text-xs text-slate-500">or continue with</span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <button
            type="button"
            aria-label="Continue with Google"
            onClick={() => void handleGoogleContinue()}
            className="h-11 rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 transition flex items-center justify-center"
          >
            {googleGlyph}
          </button>

          <button
            type="button"
            aria-label="Continue with GitHub"
            onClick={() => void handleSupabaseProvider('github', 'GitHub')}
            className="h-11 rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 transition flex items-center justify-center text-slate-900"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
              />
            </svg>
          </button>

          <button
            type="button"
            aria-label="Continue with Microsoft"
            onClick={() => void handleSupabaseProvider('azure', 'Microsoft')}
            className="h-11 rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 transition flex items-center justify-center"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="2" y="2" width="9" height="9" fill="#F25022" />
              <rect x="13" y="2" width="9" height="9" fill="#7FBA00" />
              <rect x="2" y="13" width="9" height="9" fill="#00A4EF" />
              <rect x="13" y="13" width="9" height="9" fill="#FFB900" />
            </svg>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 mb-4">
      <div
        ref={gsiContainerRef}
        className={gsiReady ? 'w-full flex justify-center' : 'hidden'}
      />

      {!gsiReady && (
        <Button
          type="button"
          variant="outline"
          className="w-full justify-center gap-2.5"
          onClick={() => void handleGoogleContinue()}
        >
          {googleGlyph}
          Continue with Google
        </Button>
      )}

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
        <span className="px-2.5 text-[11px] uppercase tracking-wider text-slate-400">
          or use email
        </span>
        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
      </div>
    </div>
  );
}

export function OAuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const oauthErr = searchParams.get('oauth_error') || searchParams.get('error_description');
    if (oauthErr) {
      setError(oauthErr);
      return;
    }

    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const directToken = hashParams.get('token');
    const supabaseAccessToken = hashParams.get('access_token');
    const authCode = searchParams.get('code');
    const inviteToken = searchParams.get('invite');

    async function completeAuth() {
      if (directToken) {
        setAccessToken(directToken);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        await useAuthStore.getState().loadMe();
        if (cancelled) return;
        if (useAuthStore.getState().user) {
          toast('Signed in with Google', 'success');
          navigate('/app', { replace: true });
        } else {
          setError('Could not load your Olly workspace after Google Sign-In.');
        }
        return;
      }

      let supaToken = supabaseAccessToken;
      if (!supaToken) {
        let supabase = getSupabaseClient();
        if (!supabase) {
          const providers = await apiRequest<OAuthProvidersResponse>('/auth/oauth/providers', {
            workspaceId: null,
          }).catch(() => null);
          supabase = getSupabaseClient(providers?.supabase);
        }
        if (supabase) {
          if (authCode) {
            await supabase.auth.exchangeCodeForSession(authCode).catch(() => null);
          }
          const { data } = await supabase.auth.getSession();
          supaToken = data.session?.access_token || null;
        }
      }

      if (!supaToken) {
        setError('Missing Google authentication token. Please sign in again.');
        return;
      }

      const res = await apiRequest<{
        user: UserProfile;
        workspaces: WorkspaceSummary[];
        accessToken: string;
      }>('/auth/supabase', {
        method: 'POST',
        workspaceId: null,
        body: JSON.stringify({ accessToken: supaToken, inviteToken }),
      });

      if (cancelled) return;
      setSession(res.user, res.workspaces, res.accessToken);
      window.history.replaceState(null, '', window.location.pathname);
      toast('Signed in with Google', 'success');
      navigate('/app', { replace: true });
    }

    void completeAuth().catch((err: unknown) => {
      if (!cancelled) {
        setError((err as { message?: string })?.message || 'Could not complete Google Sign-In.');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [navigate, searchParams, setSession, toast]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <Card className="w-full max-w-md p-7 text-center space-y-4">
        <BrandLogo size="lg" />
        {error ? (
          <>
            <h1 className="text-lg font-bold text-rose-600">Google Sign-In failed</h1>
            <p className="text-xs text-slate-600 dark:text-slate-300">{error}</p>
            <Link to="/login">
              <Button className="w-full">Back to Sign in</Button>
            </Link>
          </>
        ) : (
          <p className="text-sm text-slate-500">Completing Google Sign-In...</p>
        )}
      </Card>
    </div>
  );
}

export function AuthTopNav({ mode }: { mode: 'login' | 'register' }) {
  const isLogin = mode === 'login';
  return (
    <header
      className={
        isLogin
          ? 'relative z-20 bg-gradient-to-b from-white/85 via-white/45 to-transparent'
          : 'relative z-20 border-b border-slate-200/70 dark:border-slate-800/80 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md'
      }
    >
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-8">
          <Link to="/" className="flex items-center shrink-0">
            <BrandLogo size="md" borderless={isLogin} />
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-800 dark:text-slate-300">
            <Link to="/" className="hover:text-[#4F2CF6] transition-colors">
              Workspace
            </Link>
            <Link to="/features" className="hover:text-[#4F2CF6] transition-colors">
              Features
            </Link>
            <Link to="/features#solutions" className="hover:text-[#4F2CF6] transition-colors">
              Solutions
            </Link>
            <Link
              to="/about"
              className="inline-flex items-center gap-1 hover:text-[#4F2CF6] transition-colors"
            >
              Resources <ChevronDown className="h-3.5 w-3.5 opacity-75" />
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2 text-xs sm:text-sm">
          {mode === 'login' ? (
            <>
              <span className="hidden sm:inline text-slate-700">
                Don&apos;t have an account?
              </span>
              <Link
                to="/register"
                className="inline-flex items-center gap-1 font-semibold text-[#5B21B6] hover:text-[#43188E]"
              >
                Sign up <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          ) : (
            <>
              <span className="hidden sm:inline text-slate-600 dark:text-slate-400">
                Already have an account?
              </span>
              <Link
                to="/login"
                className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700"
              >
                Sign in <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const oauthError = searchParams.get('oauth_error');
  const { toast } = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(oauthError || '');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        user: UserProfile;
        workspaces: WorkspaceSummary[];
        accessToken: string;
      }>('/auth/login', {
        method: 'POST',
        workspaceId: null,
        body: JSON.stringify({ email, password, rememberMe, ...(needsMfa ? { mfaCode } : {}) }),
      });
      setSession(res.user, res.workspaces, res.accessToken);
      if (inviteToken) {
        await apiRequest('/workspaces/invitations/accept', {
          method: 'POST',
          workspaceId: null,
          body: JSON.stringify({ token: inviteToken }),
        }).catch(() => {});
        await useAuthStore.getState().loadMe();
      }
      toast('Signed in to OllySpace', 'success');
      navigate('/app');
    } catch (err: unknown) {
      const apiErr = err as { code?: string; status?: number; message?: string };
      const supabase = getSupabaseClient();
      if (supabase && apiErr.status === 401 && !needsMfa) {
        const supaLogin = await supabase.auth.signInWithPassword({ email, password }).catch(() => null);
        if (supaLogin?.data?.session?.access_token) {
          const res = await apiRequest<{
            user: UserProfile;
            workspaces: WorkspaceSummary[];
            accessToken: string;
          }>('/auth/supabase', {
            method: 'POST',
            workspaceId: null,
            body: JSON.stringify({
              accessToken: supaLogin.data.session.access_token,
              inviteToken,
            }),
          });
          setSession(res.user, res.workspaces, res.accessToken);
          toast('Signed in to Olly', 'success');
          navigate('/app');
          return;
        }
      }
      if (apiErr.code === 'MFA_REQUIRED') {
        setNeedsMfa(true);
        setError('Enter your MFA verification code to continue.');
      } else {
        setError(apiErr.message || 'Sign in failed');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen flex flex-col overflow-hidden bg-[#ECEFFF]">
      {/* Full-bleed Sunlit Office Background + Upper-Left Soft Veil + Periwinkle Right Waves */}
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <img
          src={appPath('/ollyspace-login-hero.jpg')}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-cover object-[24%_bottom] lg:object-bottom select-none"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 16% 18%, rgba(255,255,255,0.88) 0%, rgba(255,255,255,0.4) 24%, rgba(255,255,255,0) 44%)',
          }}
        />
        <div className="absolute -top-24 -right-20 h-[440px] w-[520px] rounded-[46%] bg-[#B5BEFF]/65 blur-[2px] rotate-12" />
        <div className="absolute top-12 -right-32 h-[360px] w-[380px] rounded-full bg-[#8793FF]/45" />
        <div className="absolute -bottom-32 -right-12 h-[420px] w-[640px] rounded-[50%] bg-[#9FA8FF]/55 -rotate-6" />
        <div className="absolute -bottom-24 right-[16%] h-[280px] w-[360px] rounded-full bg-[#7A84F8]/30 blur-2xl" />
      </div>

      <AuthTopNav mode="login" />

      <main className="relative z-10 flex-1 max-w-[1380px] w-full mx-auto px-5 sm:px-8 lg:px-10 pt-1 pb-5 lg:py-3 grid lg:grid-cols-12 gap-6 items-center">
        {/* Left Hero Typography, Floating Workspace Cards & Bottom Trust Strip */}
        <section className="hidden lg:flex lg:col-span-7 flex-col justify-between min-h-[calc(100vh-5.5rem)] py-1">
          <div>
            <div className="space-y-3 max-w-xl">
              <h1 className="text-[48px] xl:text-[56px] font-extrabold tracking-tight text-slate-950 leading-[1.06]">
                Work Together.
                <br />
                <span className="bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#6D28D9] bg-clip-text text-transparent">
                  Achieve{' '}
                </span>
                <span className="relative inline-block text-[#EC1B7E]">
                  More.
                  <svg
                    viewBox="0 0 156 16"
                    className="absolute -bottom-2 left-0 w-full h-3.5 text-[#EC1B7E]"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M3 11.5C44 3.5 110 2.5 153 8.5"
                      stroke="currentColor"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </h1>
              <p className="text-[16px] font-medium text-slate-800 max-w-md pt-1">
                Bring your team together with a powerful workspace.
              </p>
            </div>

            {/* Floating Workspace Feature Cards */}
            <div className="mt-7 flex flex-wrap items-start gap-5">
              {/* Announcements Card */}
              <div className="-rotate-2 bg-white/95 backdrop-blur-md rounded-2xl shadow-[0_14px_34px_rgba(30,27,75,0.12)] border border-white px-4 py-3.5 w-48">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Megaphone className="h-4 w-4 text-[#5B21B6]" />
                  Announcements
                </div>
                <div className="mt-2.5 space-y-1.5">
                  <div className="h-2 w-28 rounded-full bg-slate-200/80" />
                  <div className="h-2 w-20 rounded-full bg-slate-100" />
                </div>
              </div>

              {/* Group Meeting Card */}
              <div className="mt-2 bg-white/95 backdrop-blur-md rounded-2xl shadow-[0_14px_34px_rgba(30,27,75,0.12)] border border-white px-4 py-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Users className="h-4 w-4 text-[#5B21B6]" />
                  Group Meeting
                </div>
                <div className="mt-2.5 flex items-center gap-2.5">
                  <div className="flex -space-x-2">
                    <span className="h-7 w-7 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                      M
                    </span>
                    <span className="h-7 w-7 rounded-full bg-indigo-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                      A
                    </span>
                    <span className="h-7 w-7 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                      R
                    </span>
                    <span className="h-7 w-7 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                      +3
                    </span>
                  </div>
                  <span className="h-7 w-7 rounded-lg bg-[#5B21B6] text-white flex items-center justify-center shadow-sm">
                    <Video className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>

              {/* # Channels Card */}
              <div className="-mt-2 rotate-2 bg-white/95 backdrop-blur-md rounded-2xl shadow-[0_14px_34px_rgba(30,27,75,0.12)] border border-white px-4 py-3.5 w-48">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                  <span className="h-5 w-5 rounded-md bg-violet-100 text-[#5B21B6] flex items-center justify-center text-[11px] font-extrabold">
                    #
                  </span>
                  Channels
                </div>
                <ul className="mt-2 space-y-1 text-xs font-medium text-slate-700">
                  <li>
                    <span className="text-blue-600 font-bold">#</span> general
                  </li>
                  <li>
                    <span className="text-emerald-600 font-bold">#</span> design
                  </li>
                  <li>
                    <span className="text-violet-600 font-bold">#</span> development
                  </li>
                  <li>
                    <span className="text-pink-600 font-bold">#</span> random
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {/* Bottom Trust Strip */}
          <div className="self-start bg-white/95 backdrop-blur-md rounded-2xl shadow-[0_14px_34px_rgba(30,27,75,0.14)] border border-white px-5 py-3 flex items-center gap-5 divide-x divide-slate-200 text-[11px] font-semibold text-slate-800">
            <span className="inline-flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-lg bg-violet-100 text-[#5B21B6] flex items-center justify-center shrink-0">
                <Shield className="h-4 w-4" />
              </span>
              <span>
                Secure
                <br />
                &amp; Reliable
              </span>
            </span>
            <span className="pl-5 inline-flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-lg bg-indigo-100 text-[#5B21B6] flex items-center justify-center shrink-0">
                <Zap className="h-4 w-4" />
              </span>
              <span>
                Real-time
                <br />
                Collaboration
              </span>
            </span>
            <span className="pl-5 inline-flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-lg bg-blue-100 text-[#2563EB] flex items-center justify-center shrink-0">
                <Cloud className="h-4 w-4" />
              </span>
              <span>
                Anytime,
                <br />
                Anywhere
              </span>
            </span>
          </div>
        </section>

        {/* Right Floating Sign-In Card */}
        <section className="lg:col-span-5 w-full max-w-[420px] mx-auto lg:ml-auto">
          <div className="rounded-[28px] p-7 shadow-[0_24px_60px_-15px_rgba(30,27,75,0.22)] border border-white bg-white">
            <div className="text-center mb-6">
              <Link to="/" className="inline-block">
                <BrandLogo size="lg" borderless />
              </Link>
              <h2 className="mt-4 text-[26px] font-extrabold tracking-tight text-slate-950">
                Welcome Back!
              </h2>
              <p className="mt-1 text-sm text-slate-600">Sign in to your workspace</p>
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="login-email" className="sr-only">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#5B21B6] focus:ring-2 focus:ring-[#5B21B6]/15 outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="sr-only">
                  Password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    id="login-password"
                    type={showPw ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full h-11 pl-10 pr-10 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#5B21B6] focus:ring-2 focus:ring-[#5B21B6]/15 outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Toggle password visibility"
                    onClick={() => setShowPw(!showPw)}
                    className="absolute right-3.5 top-3.5 text-slate-400 hover:text-slate-600"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {needsMfa && (
                <Input
                  label="MFA Code"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="6-digit code"
                />
              )}

              <div className="flex items-center justify-between text-xs pt-0.5">
                <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 text-[#5B21B6]"
                  />
                  Remember me
                </label>
                <Link
                  to="/forgot-password"
                  className="text-[#5B21B6] hover:underline font-semibold"
                >
                  Forgot password?
                </Link>
              </div>

              <Button
                type="submit"
                loading={loading}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-[#4F2CF6] to-[#5B21B6] hover:opacity-95 text-white font-semibold text-[15px] shadow-lg shadow-indigo-600/25"
              >
                Sign In <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <div className="mt-5">
              <GoogleAuthSection
                inviteToken={inviteToken}
                onError={setError}
                variant="compact-grid"
              />
            </div>

            <Link
              to="/register"
              className="mt-5 flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#F4F5FA] hover:bg-[#ECEEF9] border border-slate-200/60 transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex -space-x-2 shrink-0">
                  <span className="h-7 w-7 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                    O
                  </span>
                  <span className="h-7 w-7 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                    S
                  </span>
                  <span className="h-7 w-7 rounded-full bg-emerald-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                    +
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    Join a thriving workspace
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Connect, collaborate and grow together.
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const { toast } = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
    companyName: '',
    workspaceName: '',
    country: 'United States',
    acceptTerms: false,
  });
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const strength = getPasswordStrength(form.password);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        user: UserProfile;
        workspace: WorkspaceSummary;
        accessToken: string;
        emailVerification?: { previewCode?: string };
      }>('/auth/register', {
        method: 'POST',
        workspaceId: null,
        body: JSON.stringify(form),
      });
      setSession(res.user, [{ ...res.workspace, role: 'owner' }], res.accessToken);
      if (inviteToken) {
        await apiRequest('/workspaces/invitations/accept', {
          method: 'POST',
          workspaceId: null,
          body: JSON.stringify({ token: inviteToken }),
        }).catch(() => {});
        await useAuthStore.getState().loadMe();
      }
      toast('Workspace created! Please verify your email.', 'success');
      navigate('/verify-email', {
        state: { email: form.email, devOtp: res.emailVerification?.previewCode },
      });
    } catch (err: unknown) {
      setError((err as { message?: string }).message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-slate-50 via-indigo-50/40 to-violet-100/60 dark:from-slate-950 dark:via-slate-950 dark:to-indigo-950/30">
      <AuthTopNav mode="register" />
      <div className="flex-1 flex items-center justify-center p-4 py-10">
        <Card className="w-full max-w-lg rounded-3xl p-7 shadow-2xl shadow-indigo-950/10 border border-white/80 dark:border-slate-800">
        <div className="text-center mb-6">
          <Link to="/" className="inline-block">
            <BrandLogo size="lg" />
          </Link>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">
            Create your OllySpace workspace
          </h1>
          <p className="mt-1 text-sm text-slate-500">Free for teams up to 15 members</p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <GoogleAuthSection inviteToken={inviteToken} onError={setError} />

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Input
              label="Full name"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="Jordan Taylor"
            />
            <Input
              label="Email address (Gmail or Work)"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="you@gmail.com or name@company.com"
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Input
              label="Company name"
              required
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              placeholder="Acme Corp"
            />
            <Input
              label="Workspace name"
              required
              value={form.workspaceName}
              onChange={(e) => setForm({ ...form, workspaceName: e.target.value })}
              placeholder="Acme HQ"
            />
          </div>
          <Input
            label="Country"
            required
            value={form.country}
            onChange={(e) => setForm({ ...form, country: e.target.value })}
          />
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="relative">
              <Input
                label="Password"
                type={showPw ? 'text' : 'password'}
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Min 8 chars, upper, lower, number"
              />
              <button
                type="button"
                aria-label="Toggle password visibility"
                onClick={() => setShowPw(!showPw)}
                className="absolute right-3 top-8 text-slate-400"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <Input
              label="Confirm password"
              type={showPw ? 'text' : 'password'}
              required
              value={form.confirmPassword}
              onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
              placeholder="Repeat password"
            />
          </div>

          {form.password && (
            <div className="space-y-1">
              <div className="flex gap-1 h-1.5">
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <div
                    key={lvl}
                    className={`flex-1 rounded-full ${
                      strength >= lvl
                        ? strength >= 4
                          ? 'bg-emerald-500'
                          : 'bg-amber-500'
                        : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                Password strength: {strength >= 4 ? 'Strong' : strength >= 3 ? 'Medium' : 'Weak'}
              </p>
            </div>
          )}

          <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={form.acceptTerms}
              onChange={(e) => setForm({ ...form, acceptTerms: e.target.checked })}
              className="mt-0.5 rounded border-slate-300 text-brand-600"
            />
            <span>
              I accept the{' '}
              <Link to="/terms" className="text-brand-600 hover:underline">
                Terms and Conditions
              </Link>{' '}
              and{' '}
              <Link to="/privacy" className="text-brand-600 hover:underline">
                Privacy Policy
              </Link>
              .
            </span>
          </label>

          <Button type="submit" loading={loading} className="w-full">
            Create Workspace
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          Already have an account?{' '}
          <Link to="/login" className="text-brand-600 font-semibold hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
      </div>
    </div>
  );
}

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const user = useAuthStore((s) => s.user);
  const locState = (location.state as { email?: string; devOtp?: string } | null) || null;
  const [email, setEmail] = useState(locState?.email || user?.email || '');
  const [code, setCode] = useState(locState?.devOtp || '');
  const [devCode, setDevCode] = useState<string | undefined>(locState?.devOtp);
  const [loading, setLoading] = useState(false);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await apiRequest('/auth/verify-email', {
        method: 'POST',
        workspaceId: null,
        body: JSON.stringify({ email, code }),
      });
      await useAuthStore.getState().loadMe().catch(() => {});
      toast('Email verified! Welcome to OllySpace.', 'success');
      navigate('/app');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Verification failed', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function resend() {
    try {
      const res = await apiRequest<{
        emailVerification?: { delivered?: boolean; previewCode?: string };
      }>('/auth/resend-otp', { method: 'POST', workspaceId: null, body: JSON.stringify({ email }) });
      const preview = res.emailVerification?.previewCode;
      setDevCode(preview);
      if (preview) {
        setCode(preview);
        toast(`Verification code generated: ${preview}`, 'success');
      } else {
        toast('Verification OTP sent to your email', 'success');
      }
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Could not resend code', 'error');
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <Card className="w-full max-w-md p-7 space-y-5">
        <div className="text-center space-y-2">
          <Link to="/" className="inline-block">
            <BrandLogo size="md" />
          </Link>
          <ShieldCheck className="h-8 w-8 text-brand-600 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Verify your email</h1>
          <p className="mt-1 text-xs text-slate-500">Enter the 6-digit OTP sent to your work email.</p>
        </div>
        {devCode && (
          <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-xs text-brand-700 dark:text-brand-300 flex items-center justify-between gap-2">
            <span>
              Verification code (SMTP not configured yet): <strong>{devCode}</strong>
            </span>
            <button
              type="button"
              onClick={() => setCode(devCode)}
              className="font-semibold underline shrink-0"
            >
              Fill code
            </button>
          </div>
        )}
        <form onSubmit={verify} className="space-y-4">
          <Input label="Work email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input label="6-digit OTP code" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
          <Button type="submit" loading={loading} className="w-full">
            Verify & Continue
          </Button>
        </form>
        <div className="flex items-center justify-between text-xs">
          <button type="button" onClick={resend} className="text-brand-600 hover:underline">
            Resend OTP
          </button>
          <Link to="/app" className="text-slate-500 hover:underline">
            Continue to workspace →
          </Link>
        </div>
      </Card>
    </div>
  );
}

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [devCode, setDevCode] = useState<string | undefined>();

  async function requestReset(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiRequest<{ emailResult?: { previewCode?: string } }>('/auth/forgot-password', {
      method: 'POST',
      workspaceId: null,
      body: JSON.stringify({ email }),
    });
    setDevCode(res.emailResult?.previewCode);
    setStep('reset');
    toast('Reset code dispatched', 'info');
  }

  async function completeReset(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/auth/reset-password', {
        method: 'POST',
        workspaceId: null,
        body: JSON.stringify({ email, code, newPassword, confirmPassword }),
      });
      toast('Password reset complete! Please sign in.', 'success');
      navigate('/login');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Reset failed', 'error');
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <Card className="w-full max-w-md p-7 space-y-5">
        <div className="text-center space-y-2">
          <Link to="/" className="inline-block">
            <BrandLogo size="md" />
          </Link>
          <CheckCircle2 className="h-8 w-8 text-brand-600 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Reset password</h1>
        </div>
        {devCode && (
          <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-xs text-brand-700 dark:text-brand-300">
            Dev reset code: <strong>{devCode}</strong>
          </div>
        )}
        {step === 'request' ? (
          <form onSubmit={requestReset} className="space-y-4">
            <Input label="Registered email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button type="submit" className="w-full">Send reset code</Button>
          </form>
        ) : (
          <form onSubmit={completeReset} className="space-y-4">
            <Input label="Verification code" required value={code} onChange={(e) => setCode(e.target.value)} />
            <Input label="New password" type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            <Input label="Confirm password" type="password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            <Button type="submit" className="w-full">Complete reset</Button>
          </form>
        )}
        <p className="text-center text-xs">
          <Link to="/login" className="text-brand-600 hover:underline">Back to sign in</Link>
        </p>
      </Card>
    </div>
  );
}
