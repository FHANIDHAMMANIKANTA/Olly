import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  MailCheck,
  Minus,
  Plus,
  ShieldCheck,
  UploadCloud,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { ThemeMenuButton } from '@/components/ThemeCustomizer';
import { Button, Card, Input, useToast } from '@/components/ui/Primitives';
import { API_ORIGIN, apiRequest, appUrl, setAccessToken } from '@/lib/api';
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
  renderOverlay,
}: {
  inviteToken: string | null;
  onError: (msg: string) => void;
  renderOverlay?: (props: {
    onClick: () => void;
    gsiContainerRef: React.RefObject<HTMLDivElement>;
    gsiReady: boolean;
  }) => React.ReactNode;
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

  if (renderOverlay) {
    return (
      <>
        {renderOverlay({
          onClick: () => void handleGoogleContinue(),
          gsiContainerRef,
          gsiReady,
        })}
      </>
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
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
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

function SocialAuthButtons({
  mode,
  inviteToken,
  onError,
}: {
  mode: 'login' | 'register';
  inviteToken: string | null;
  onError: (msg: string) => void;
}) {
  const { toast } = useToast();
  const providerMessage =
    mode === 'login'
      ? 'Please use Google or your email and password to sign in.'
      : 'Please use Google or verify your email with an 8-character OTP to sign up.';

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2.5">
        <GoogleAuthSection
          inviteToken={inviteToken}
          onError={onError}
          renderOverlay={({ onClick, gsiContainerRef, gsiReady }) => (
            <div className="relative h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 shadow-xs overflow-hidden flex items-center justify-center transition-colors">
              <button
                type="button"
                aria-label="Continue with Google"
                onClick={onClick}
                className="w-full h-full flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                <span>Google</span>
              </button>
              <div
                ref={gsiContainerRef}
                className={
                  gsiReady
                    ? 'absolute inset-0 opacity-[0.001] overflow-hidden cursor-pointer'
                    : 'hidden'
                }
              />
            </div>
          )}
        />

        <button
          type="button"
          aria-label={mode === 'login' ? 'GitHub Sign In' : 'GitHub Sign Up'}
          onClick={() => toast(providerMessage, 'info')}
          className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 shadow-xs flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
        >
          <svg
            className="h-4 w-4 shrink-0 text-slate-900 dark:text-white"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
            />
          </svg>
          <span>GitHub</span>
        </button>

        <button
          type="button"
          aria-label={mode === 'login' ? 'Microsoft Sign In' : 'Microsoft Sign Up'}
          onClick={() => toast(providerMessage, 'info')}
          className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 shadow-xs flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
        >
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#f25022" d="M2 2h9.5v9.5H2z" />
            <path fill="#7fba00" d="M12.5 2H22v9.5h-9.5z" />
            <path fill="#00a4ef" d="M2 12.5h9.5V22H2z" />
            <path fill="#ffb900" d="M12.5 12.5H22V22h-9.5z" />
          </svg>
          <span>Microsoft</span>
        </button>
      </div>
    </div>
  );
}

async function compressCircularAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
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
  return (
    <header className="relative z-20 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-8">
          <Link to="/" className="flex items-center shrink-0">
            <BrandLogo size="md" />
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-700 dark:text-slate-300">
            <Link to="/" className="hover:text-brand-600 transition-colors">
              Workspace
            </Link>
            <Link to="/features" className="hover:text-brand-600 transition-colors">
              Features
            </Link>
            <Link to="/features#solutions" className="hover:text-brand-600 transition-colors">
              Solutions
            </Link>
            <Link to="/about" className="inline-flex items-center gap-1 hover:text-brand-600 transition-colors">
              Resources <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2.5 text-xs sm:text-sm">
          <ThemeMenuButton variant="nav" />
          {mode === 'login' ? (
            <>
              <span className="hidden sm:inline text-slate-600 dark:text-slate-400">
                Don&apos;t have an account?
              </span>
              <Link
                to="/register"
                className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700"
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
  const [manualInviteToken, setManualInviteToken] = useState(inviteToken || '');
  const [showInviteInput, setShowInviteInput] = useState(Boolean(inviteToken));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(oauthError || '');
  const activeInviteToken = manualInviteToken.trim() || null;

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
      if (activeInviteToken) {
        await apiRequest('/workspaces/invitations/accept', {
          method: 'POST',
          workspaceId: null,
          body: JSON.stringify({ token: activeInviteToken }),
        }).catch(() => {});
        await useAuthStore.getState().loadMe();
      }
      toast(
        activeInviteToken ? 'Signed in & joined invited workspace!' : 'Signed in to OllySpace',
        'success'
      );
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
              inviteToken: activeInviteToken,
            }),
          });
          setSession(res.user, res.workspaces, res.accessToken);
          toast('Signed in to OllySpace', 'success');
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
    <div className="min-h-screen w-full flex flex-col bg-white dark:bg-slate-950">
      <AuthTopNav mode="login" />

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md rounded-2xl p-7 sm:p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-center mb-6">
            <Link to="/" className="inline-flex justify-center">
              <BrandLogo size="lg" />
            </Link>
            <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">
              Welcome Back!
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Sign in to your OllySpace workspace
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError('')}
                className="font-bold text-rose-500 hover:text-rose-700 shrink-0"
                aria-label="Dismiss error"
              >
                ×
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              id="login-email"
              label="Email address"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com or you@gmail.com"
            />

            <div className="relative">
              <Input
                id="login-password"
                label="Password"
                type={showPw ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
              <button
                type="button"
                aria-label="Toggle password visibility"
                onClick={() => setShowPw(!showPw)}
                className="absolute right-3 top-8 text-slate-400 hover:text-slate-600"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {needsMfa && (
              <Input
                id="login-mfa"
                label="MFA Verification Code"
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="6-digit code"
              />
            )}

            <div className="flex items-center justify-between text-xs">
              <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-brand-600"
                />
                Remember me
              </label>
              <Link to="/forgot-password" className="text-brand-600 hover:underline font-medium">
                Forgot password?
              </Link>
            </div>

            <Button type="submit" loading={loading} className="w-full h-11 rounded-xl">
              Sign In <ArrowRight className="h-4 w-4" />
            </Button>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowInviteInput((v) => !v)}
                className="text-xs font-medium text-slate-500 hover:text-brand-600 transition"
              >
                {showInviteInput ? 'Hide invite token field' : 'Have a workspace invite token? Paste it here'}
              </button>
              {showInviteInput && (
                <div className="mt-2">
                  <Input
                    id="login-invite-token"
                    label="Workspace Invite Token (optional)"
                    value={manualInviteToken}
                    onChange={(e) => setManualInviteToken(e.target.value)}
                    placeholder="Paste invite token from email to join workspace"
                  />
                </div>
              )}
            </div>
          </form>

          <div className="mt-5 space-y-3">
            <div className="relative flex items-center">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="px-2.5 text-[11px] uppercase tracking-wider text-slate-400">
                or continue with
              </span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>
            <SocialAuthButtons mode="login" inviteToken={activeInviteToken} onError={setError} />
          </div>

          <p className="mt-5 text-center text-xs text-slate-500">
            Don&apos;t have an account?{' '}
            <Link
              to={activeInviteToken ? `/register?invite=${encodeURIComponent(activeInviteToken)}` : '/register'}
              className="text-brand-600 font-semibold hover:underline"
            >
              Sign up
            </Link>
          </p>
        </Card>
      </main>
    </div>
  );
}

function useAnimatedNumber(target: number, durationMs = 450): number {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const startVal = currentRef.current;
    if (startVal === target) return;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVal = Math.round(startVal + (target - startVal) * eased);
      currentRef.current = nextVal;
      setDisplay(nextVal);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return display;
}

function getTeamTierLabel(count: number): string {
  if (count === 0) return 'Solo Explorer';
  if (count <= 15) return 'Founding Team';
  if (count <= 100) return 'Growing Startup';
  if (count <= 1000) return 'Scaling Company';
  return 'Enterprise Organization';
}

export function RegisterPage({ initialStep = 1 }: { initialStep?: 1 | 2 | 3 }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const isCreateWorkspaceMode =
    location.pathname === '/create-workspace' ||
    searchParams.get('mode') === 'create-workspace';
  const { toast } = useToast();
  const currentUser = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);

  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [form, setForm] = useState({
    fullName: isCreateWorkspaceMode && currentUser?.fullName ? currentUser.fullName : '',
    email: isCreateWorkspaceMode && currentUser?.email ? currentUser.email : '',
    password: '',
    confirmPassword: '',
    companyName: '',
    workspaceName: '',
    country: 'United States',
    acceptTerms: false,
  });
  const [avatarUrl, setAvatarUrl] = useState<string>(
    isCreateWorkspaceMode && currentUser?.avatarUrl ? currentUser.avatarUrl : ''
  );
  const [employeeCount, setEmployeeCount] = useState<number>(25);
  const animatedEmployeeCount = useAnimatedNumber(employeeCount);
  const [inviteInput, setInviteInput] = useState('');
  const [inviteEmails, setInviteEmails] = useState<string[]>([]);
  const [showPw, setShowPw] = useState(false);
  const [manualInviteToken, setManualInviteToken] = useState(inviteToken || '');
  const [showInviteBox, setShowInviteBox] = useState(Boolean(inviteToken));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const activeInviteToken = manualInviteToken.trim() || null;

  // Inline 8-character email OTP verification state
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpChallengeToken, setOtpChallengeToken] = useState('');
  const [otpSentToEmail, setOtpSentToEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpDevPreview, setOtpDevPreview] = useState<string | undefined>();
  const [verifiedEmailToken, setVerifiedEmailToken] = useState('');
  const [verifiedEmailAddress, setVerifiedEmailAddress] = useState('');
  const [verifiedMode, setVerifiedMode] = useState<'register' | 'workspace'>('register');

  useEffect(() => {
    if (isCreateWorkspaceMode && currentUser) {
      setForm((prev) => ({
        ...prev,
        email: prev.email || currentUser.email || '',
        fullName: prev.fullName || currentUser.fullName || '',
      }));
      if (currentUser.avatarUrl) {
        setAvatarUrl((prev) => prev || currentUser.avatarUrl || '');
      }
    }
  }, [isCreateWorkspaceMode, currentUser]);

  const normalizedEmail = form.email.trim().toLowerCase();
  const isExistingUserWorkspaceOtp = Boolean(
    currentUser && normalizedEmail === currentUser.email.toLowerCase()
  );
  const isEmailVerified =
    Boolean(verifiedEmailToken) && verifiedEmailAddress === normalizedEmail;
  const isOtpOpen =
    !isEmailVerified &&
    Boolean(otpChallengeToken) &&
    otpSentToEmail === normalizedEmail;

  const strength = getPasswordStrength(form.password);

  function handleEmailChange(nextEmail: string) {
    setForm({ ...form, email: nextEmail });
    if (nextEmail.trim().toLowerCase() !== verifiedEmailAddress) {
      setVerifiedEmailToken('');
      setVerifiedEmailAddress('');
      setVerifiedMode('register');
    }
    if (nextEmail.trim().toLowerCase() !== otpSentToEmail) {
      setOtpChallengeToken('');
      setOtpCode('');
      setOtpDevPreview(undefined);
    }
  }

  async function handleSendSignupOtp() {
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Enter a valid email address first to receive your 8-character OTP.');
      return;
    }
    setError('');
    setOtpSending(true);
    try {
      const endpoint = isExistingUserWorkspaceOtp
        ? '/workspaces/otp/send'
        : '/auth/signup-otp/send';
      const res = await apiRequest<{
        sent: boolean;
        challengeToken: string;
        emailVerification?: { delivered?: boolean; previewCode?: string };
      }>(endpoint, {
        method: 'POST',
        workspaceId: null,
        body: JSON.stringify({ email: normalizedEmail }),
      });
      setOtpChallengeToken(res.challengeToken);
      setOtpSentToEmail(normalizedEmail);
      setOtpCode('');
      const preview = res.emailVerification?.previewCode;
      setOtpDevPreview(preview);
      if (preview) {
        toast(`8-character OTP generated: ${preview}`, 'success');
      } else {
        toast(`8-character verification OTP sent to ${normalizedEmail}`, 'success');
      }
    } catch (err: unknown) {
      setError((err as { message?: string }).message || 'Could not send 8-character OTP email.');
    } finally {
      setOtpSending(false);
    }
  }

  async function handleConfirmSignupOtp() {
    const cleanCode = otpCode.trim().toUpperCase();
    if (cleanCode.length !== 8) {
      setError('Please enter the complete 8-character OTP code from your email.');
      return;
    }
    setError('');
    setOtpVerifying(true);
    try {
      const useWorkspaceEndpoint = isExistingUserWorkspaceOtp;
      const endpoint = useWorkspaceEndpoint
        ? '/workspaces/otp/verify'
        : '/auth/signup-otp/verify';
      const res = await apiRequest<{ verified: boolean; verifiedEmailToken: string }>(
        endpoint,
        {
          method: 'POST',
          workspaceId: null,
          body: JSON.stringify({
            email: normalizedEmail,
            code: cleanCode,
            challengeToken: otpChallengeToken,
          }),
        }
      );
      setVerifiedEmailToken(res.verifiedEmailToken);
      setVerifiedEmailAddress(normalizedEmail);
      setVerifiedMode(useWorkspaceEndpoint ? 'workspace' : 'register');
      setOtpChallengeToken('');
      setOtpDevPreview(undefined);
      toast('Email verified with 8-character OTP!', 'success');
    } catch (err: unknown) {
      setError((err as { message?: string }).message || 'Invalid 8-character OTP code.');
    } finally {
      setOtpVerifying(false);
    }
  }

  async function handleAvatarSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, or WebP).');
      return;
    }
    try {
      const dataUrl = await compressCircularAvatar(file);
      setAvatarUrl(dataUrl);
      setError('');
    } catch {
      setError('Could not process that photo. Please try another image.');
    }
  }

  function handleStage1Next() {
    setError('');
    if (!isEmailVerified) {
      setError('Please click Verify Email and confirm the 8-character OTP sent to your email.');
      return;
    }
    setStep(2);
  }

  function handleStage2Next(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (form.fullName.trim().length < 2) {
      setError('Enter your full name (at least 2 characters).');
      return;
    }
    if (form.companyName.trim().length < 2 || form.workspaceName.trim().length < 2) {
      setError('Enter both your company name and workspace name.');
      return;
    }
    if (verifiedMode !== 'workspace') {
      if (
        form.password.length < 8 ||
        !/[A-Z]/.test(form.password) ||
        !/[a-z]/.test(form.password) ||
        !/[0-9]/.test(form.password)
      ) {
        setError('Password must be 8+ characters with uppercase, lowercase, and a number.');
        return;
      }
      if (form.password !== form.confirmPassword) {
        setError('Password and Confirm password do not match.');
        return;
      }
    }
    if (!form.acceptTerms) {
      setError('Please accept the Terms and Conditions and Privacy Policy.');
      return;
    }
    setStep(3);
  }

  function addInviteEmails(rawText: string) {
    const candidates = rawText
      .split(/[\s,;]+/)
      .map((item) => item.trim().toLowerCase())
      .filter((item) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item));
    if (candidates.length === 0) return;
    setInviteEmails((prev) => Array.from(new Set([...prev, ...candidates])));
    setInviteInput('');
  }

  function handleCopyInviteLink() {
    const shareUrl = `${window.location.origin}${appUrl('/register')}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(shareUrl);
    }
    toast('Workspace invite link copied!', 'success');
  }

  async function completeRegistration(skipInvites = false) {
    setError('');
    setLoading(true);
    const pendingExtras = skipInvites
      ? []
      : inviteInput
          .split(/[\s,;]+/)
          .map((item) => item.trim().toLowerCase())
          .filter((item) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item));
    const allInvites = skipInvites ? [] : Array.from(new Set([...inviteEmails, ...pendingExtras]));

    try {
      if (verifiedMode === 'workspace' && currentUser) {
        const wsRes = await apiRequest<{ workspace: WorkspaceSummary }>('/workspaces', {
          method: 'POST',
          workspaceId: null,
          body: JSON.stringify({
            name: form.workspaceName.trim(),
            description: `${form.companyName.trim()} workspace`,
            companySize: String(employeeCount),
            country: form.country,
            fullName: form.fullName.trim(),
            ...(avatarUrl ? { avatarUrl } : {}),
          }),
        });
        if (allInvites.length > 0 && wsRes.workspace?.id) {
          await Promise.all(
            allInvites.map((invitee) =>
              apiRequest(`/workspaces/${wsRes.workspace.id}/invitations`, {
                method: 'POST',
                workspaceId: wsRes.workspace.id,
                body: JSON.stringify({ email: invitee, roleName: 'member' }),
              }).catch(() => null)
            )
          );
        }
        await useAuthStore.getState().loadMe();
        if (wsRes.workspace?.id) {
          useAuthStore.getState().selectWorkspace(wsRes.workspace.id);
        }
        toast(
          allInvites.length > 0
            ? `Workspace "${wsRes.workspace.name}" created & ${allInvites.length} teammate invite(s) sent!`
            : `Workspace "${wsRes.workspace.name}" created!`,
          'success'
        );
        navigate('/app');
        return;
      }

      const res = await apiRequest<{
        user: UserProfile;
        workspace: WorkspaceSummary;
        accessToken: string;
        emailVerification?: { previewCode?: string; alreadyVerified?: boolean };
      }>('/auth/register', {
        method: 'POST',
        workspaceId: null,
        body: JSON.stringify({
          ...form,
          companySize: String(employeeCount),
          ...(avatarUrl ? { avatarUrl } : {}),
          ...(isEmailVerified ? { verifiedEmailToken } : {}),
        }),
      });
      setSession(res.user, [{ ...res.workspace, role: 'owner' }], res.accessToken);
      if (activeInviteToken) {
        await apiRequest('/workspaces/invitations/accept', {
          method: 'POST',
          workspaceId: null,
          body: JSON.stringify({ token: activeInviteToken }),
        }).catch(() => {});
        await useAuthStore.getState().loadMe();
      }
      if (allInvites.length > 0 && res.workspace?.id) {
        await Promise.all(
          allInvites.map((invitee) =>
            apiRequest(`/workspaces/${res.workspace.id}/invitations`, {
              method: 'POST',
              workspaceId: res.workspace.id,
              body: JSON.stringify({ email: invitee, roleName: 'member' }),
            }).catch(() => null)
          )
        );
      }
      if (res.user.emailVerified || res.emailVerification?.alreadyVerified) {
        toast(
          allInvites.length > 0
            ? `Workspace created & ${allInvites.length} teammate invite(s) sent!`
            : 'Workspace created! Welcome to OllySpace.',
          'success'
        );
        navigate('/app');
      } else {
        toast('Workspace created! Enter the 8-character OTP sent to your email.', 'success');
        navigate('/verify-email', {
          state: { email: form.email, devOtp: res.emailVerification?.previewCode },
        });
      }
    } catch (err: unknown) {
      setError((err as { message?: string }).message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  }

  const stageMeta = [
    { id: 1 as const, label: 'Verify Email' },
    { id: 2 as const, label: 'Profile & Workspace' },
    { id: 3 as const, label: 'Team & Invite' },
  ];

  const previewInitials = (form.fullName || form.email || 'OS')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen w-full flex flex-col bg-white dark:bg-slate-950">
      <AuthTopNav mode="register" />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 grid lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Left Column: 3-Stage Plain White Onboarding Wizard */}
        <section className="lg:col-span-7 w-full max-w-xl mx-auto lg:mx-0">
          {/* Website Logo + 3-Stage Progress Header */}
          <div className="mb-7 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <Link to="/" className="inline-flex items-center">
                <BrandLogo size="lg" />
              </Link>
              {isCreateWorkspaceMode && currentUser && (
                <Link
                  to="/app"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-brand-400 hover:text-brand-600 transition"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to OllySpace
                </Link>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                {stageMeta.map((s) => {
                  const active = step === s.id;
                  const completed = step > s.id;
                  return (
                    <div key={s.id} className="flex-1 space-y-1.5">
                      <div
                        className={`h-1.5 rounded-full transition-all duration-300 ${
                          completed
                            ? 'bg-emerald-500'
                            : active
                            ? 'bg-brand-600'
                            : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                      />
                      <div
                        className={`text-[11px] font-semibold flex items-center gap-1 ${
                          completed
                            ? 'text-emerald-600'
                            : active
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-400'
                        }`}
                      >
                        <span>{s.id}.</span>
                        <span className="truncate">{s.label}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError('')}
                className="font-bold text-rose-500 hover:text-rose-700 shrink-0"
                aria-label="Dismiss error"
              >
                ×
              </button>
            </div>
          )}

          {/* STAGE 1: Email Verification (8-Char OTP) + Google / GitHub / Microsoft */}
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {isCreateWorkspaceMode
                    ? 'Verify your email to create a workspace'
                    : 'Verify your email to get started'}
                </h1>
                <p className="mt-1.5 text-sm text-slate-500">
                  We&apos;ll send an 8-character OTP directly to your email inbox.
                </p>
              </div>

              <div className="space-y-3 rounded-2xl p-4 sm:p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="signup-email"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Email address (Gmail or Work)
                  </label>
                  {isEmailVerified ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="h-3 w-3" /> Verified
                    </span>
                  ) : isOtpOpen ? (
                    <span className="text-[11px] font-semibold text-brand-600">
                      8-character OTP sent
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">8-char OTP</span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="signup-email"
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    placeholder="you@gmail.com or name@company.com"
                    className="flex-1 h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 outline-none"
                  />
                  <Button
                    type="button"
                    variant={isEmailVerified ? 'secondary' : 'primary'}
                    loading={otpSending}
                    disabled={isEmailVerified}
                    onClick={() => void handleSendSignupOtp()}
                    className={
                      isEmailVerified
                        ? 'h-11 shrink-0 rounded-xl bg-emerald-600 hover:bg-emerald-600 text-white'
                        : 'h-11 shrink-0 rounded-xl px-4'
                    }
                  >
                    <MailCheck className="h-4 w-4" />
                    {isEmailVerified ? 'Verified' : isOtpOpen ? 'Resend OTP' : 'Verify Email'}
                  </Button>
                </div>

                {isOtpOpen && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        Enter the <strong>8-character OTP</strong> sent to{' '}
                        <strong className="text-slate-900 dark:text-white">{otpSentToEmail}</strong>
                      </span>
                      <span className="font-mono font-semibold text-brand-600">
                        {otpCode.length}/8
                      </span>
                    </div>

                    {otpDevPreview && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-brand-50 dark:bg-brand-950/50 text-xs text-brand-700 dark:text-brand-300">
                        <span>
                          Preview OTP: <strong className="font-mono">{otpDevPreview}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setOtpCode(otpDevPreview)}
                          className="font-semibold underline"
                        >
                          Fill code
                        </button>
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input
                        id="signup-otp"
                        type="text"
                        aria-label="8-character OTP code"
                        maxLength={8}
                        value={otpCode}
                        onChange={(e) =>
                          setOtpCode(
                            e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
                          )
                        }
                        placeholder="A7K9P2X4"
                        className="flex-1 h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm font-bold tracking-[0.28em] text-center uppercase text-slate-900 dark:text-white focus:border-brand-500 outline-none"
                      />
                      <Button
                        type="button"
                        loading={otpVerifying}
                        onClick={() => void handleConfirmSignupOtp()}
                        className="h-11 shrink-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4"
                      >
                        Confirm OTP
                      </Button>
                    </div>
                  </div>
                )}

                <Button
                  type="button"
                  onClick={handleStage1Next}
                  className="w-full h-11 rounded-xl"
                >
                  Next <ArrowRight className="h-4 w-4" />
                </Button>
              </div>

              <div className="space-y-3">
                <div className="relative flex items-center">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                  <span className="px-3 text-[11px] uppercase tracking-wider text-slate-400">
                    or continue with
                  </span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                </div>
                <SocialAuthButtons mode="register" inviteToken={activeInviteToken} onError={setError} />
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowInviteBox((v) => !v)}
                  className="text-xs font-medium text-slate-500 hover:text-brand-600 transition"
                >
                  {showInviteBox
                    ? 'Hide invite token field'
                    : 'Invited to an existing workspace? Paste invite token'}
                </button>
                {showInviteBox && (
                  <div className="rounded-xl p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <Input
                      id="register-invite-token"
                      label="Workspace Invite Token"
                      value={manualInviteToken}
                      onChange={(e) => setManualInviteToken(e.target.value)}
                      placeholder="Paste invite token from your invitation email"
                    />
                    <p className="text-[11px] text-slate-500">
                      Already have an account?{' '}
                      <Link
                        to={
                          activeInviteToken
                            ? `/login?invite=${encodeURIComponent(activeInviteToken)}`
                            : '/login'
                        }
                        className="text-brand-600 font-semibold hover:underline"
                      >
                        Sign in with this invite token →
                      </Link>
                    </p>
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-500">
                Already have an account?{' '}
                <Link
                  to={
                    activeInviteToken
                      ? `/login?invite=${encodeURIComponent(activeInviteToken)}`
                      : '/login'
                  }
                  className="text-brand-600 font-semibold hover:underline"
                >
                  Sign in
                </Link>
              </p>
            </div>
          )}

          {/* STAGE 2: Name, Circular Profile Photo, Company, Workspace & Password */}
          {step === 2 && (
            <form onSubmit={handleStage2Next} className="space-y-5">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep(1);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to email
              </button>

              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  What&apos;s your name &amp; workspace?
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Add your profile photo, company details, and password to secure your space.
                </p>
              </div>

              {/* Name + Circular Shape Photo Upload */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-5 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="relative shrink-0 self-start sm:self-center">
                  <label
                    htmlFor="signup-avatar"
                    aria-label="Upload profile photo"
                    className="block h-20 w-20 rounded-full border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 overflow-hidden cursor-pointer hover:border-brand-500 transition-colors flex items-center justify-center"
                  >
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt="Profile preview"
                        className="h-full w-full rounded-full object-cover"
                      />
                    ) : (
                      <span className="text-lg font-bold text-slate-400">
                        {previewInitials}
                      </span>
                    )}
                  </label>
                  <label
                    htmlFor="signup-avatar"
                    className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer hover:text-brand-600"
                    title="Upload circular photo"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                  </label>
                  <input
                    id="signup-avatar"
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleAvatarSelect(e)}
                    className="sr-only"
                  />
                </div>

                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="signup-fullname"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Your full name
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {Math.max(0, 60 - form.fullName.length)}
                    </span>
                  </div>
                  <input
                    id="signup-fullname"
                    type="text"
                    required
                    maxLength={60}
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    placeholder="Jordan Taylor"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 outline-none"
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Add a circular photo (optional)</span>
                    {avatarUrl && (
                      <button
                        type="button"
                        onClick={() => setAvatarUrl('')}
                        className="text-rose-600 hover:underline font-medium"
                      >
                        Remove photo
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <Input
                  id="signup-company"
                  label="Company name"
                  required
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder="Acme Corp"
                />
                <Input
                  id="signup-workspace"
                  label="Workspace name"
                  required
                  value={form.workspaceName}
                  onChange={(e) => setForm({ ...form, workspaceName: e.target.value })}
                  placeholder="Acme HQ"
                />
              </div>

              <Input
                id="signup-country"
                label="Country"
                required
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
              />

              {verifiedMode === 'workspace' ? (
                <div className="rounded-xl p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Verified account <strong>{form.email}</strong> — your new workspace will be added directly to your OllySpace account.
                  </span>
                </div>
              ) : (
                <>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="relative">
                      <Input
                        id="signup-password"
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
                        className="absolute right-3 top-8 text-slate-400 hover:text-slate-600"
                      >
                        {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <Input
                      id="signup-confirm-password"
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
                </>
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
                  <Link to="/terms" className="text-brand-600 hover:underline font-medium">
                    Terms and Conditions
                  </Link>{' '}
                  and{' '}
                  <Link to="/privacy" className="text-brand-600 hover:underline font-medium">
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>

              <Button type="submit" className="w-full h-11 rounded-xl">
                Next <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          )}

          {/* STAGE 3: Animated Employee Count (0 - 10,000) & Custom OllySpace Teammate Invite */}
          {step === 3 && (
            <div className="space-y-6">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep(2);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to workspace setup
              </button>

              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Team size &amp; bring your crew
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Set how many employees work with you (0–10,000) and optionally invite core teammates.
                </p>
              </div>

              {/* Animated Employee Count Selector (0 to 10,000) */}
              <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Users className="h-4 w-4 text-brand-600" />
                      How many employees?
                    </div>
                    <div className="mt-1 flex items-baseline gap-2.5">
                      <span
                        data-testid="employee-count-display"
                        className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white tabular-nums transition-transform duration-200"
                      >
                        {animatedEmployeeCount.toLocaleString()}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                        {getTeamTierLabel(employeeCount)}
                      </span>
                    </div>
                  </div>

                  {/* Animated Stepper & Direct Input */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Decrease employee count"
                      onClick={() => setEmployeeCount((c) => Math.max(0, c - (c > 100 ? 50 : 5)))}
                      className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 active:scale-95 transition"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      type="number"
                      aria-label="Employee count input"
                      min={0}
                      max={10000}
                      value={employeeCount}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val)) {
                          setEmployeeCount(Math.min(10000, Math.max(0, Math.round(val))));
                        }
                      }}
                      className="w-20 h-9 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-center text-sm font-bold text-slate-900 dark:text-white tabular-nums outline-none focus:border-brand-500"
                    />
                    <button
                      type="button"
                      aria-label="Increase employee count"
                      onClick={() => setEmployeeCount((c) => Math.min(10000, c + (c >= 100 ? 50 : 5)))}
                      className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 active:scale-95 transition"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  aria-label="Employee count range"
                  min={0}
                  max={10000}
                  step={1}
                  value={employeeCount}
                  onChange={(e) => setEmployeeCount(Number(e.target.value))}
                  className="w-full accent-brand-600 cursor-pointer"
                />

                <div className="flex flex-wrap gap-1.5">
                  {[0, 10, 50, 250, 1000, 5000, 10000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setEmployeeCount(preset)}
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-all active:scale-95 ${
                        employeeCount === preset
                          ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand-400'
                      }`}
                    >
                      {preset.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom OllySpace Teammate Invitation Box */}
              <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="signup-invites"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                  >
                    <UserPlus className="h-4 w-4 text-brand-600" />
                    Invite teammates by email (optional)
                  </label>
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy Invite Link
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    id="signup-invites"
                    type="text"
                    value={inviteInput}
                    onChange={(e) => setInviteInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addInviteEmails(inviteInput);
                      }
                    }}
                    placeholder="alex@company.com, maria@gmail.com"
                    className="flex-1 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-brand-500 outline-none"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => addInviteEmails(inviteInput)}
                    className="h-10 rounded-xl shrink-0"
                  >
                    Add
                  </Button>
                </div>

                {inviteEmails.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {inviteEmails.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        {item}
                        <button
                          type="button"
                          aria-label={`Remove ${item}`}
                          onClick={() =>
                            setInviteEmails((prev) => prev.filter((e) => e !== item))
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <Button
                    type="button"
                    loading={loading}
                    onClick={() => void completeRegistration(false)}
                    className="flex-1 h-11 rounded-xl"
                  >
                    Create Workspace <ArrowRight className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={loading}
                    onClick={() => void completeRegistration(true)}
                    className="h-11 rounded-xl text-slate-500"
                  >
                    Skip &amp; Launch
                  </Button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Original Clean OllySpace Live Workspace Preview */}
        <aside className="lg:col-span-5 hidden lg:block sticky top-10">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-brand-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
                  {(form.workspaceName || 'O').trim().slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {form.workspaceName || 'Your OllySpace'}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {form.companyName || 'Company workspace'}
                  </div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                {animatedEmployeeCount.toLocaleString()} seats
              </span>
            </div>

            <div className="p-5 space-y-5">
              {/* Live User Circular Avatar Preview */}
              <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <div className="relative shrink-0">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt="Your avatar"
                      className="h-12 w-12 rounded-full object-cover ring-2 ring-white dark:ring-slate-900"
                    />
                  ) : (
                    <div className="h-12 w-12 rounded-full bg-brand-100 text-brand-700 font-bold text-sm flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                      {previewInitials}
                    </div>
                  )}
                  <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {form.fullName || 'Your Name'}
                    <span className="ml-1.5 text-[11px] font-normal text-slate-400">Owner</span>
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {form.email || 'you@company.com'}
                  </div>
                </div>
              </div>

              {/* Live Channels & Invited Teammates */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Workspace Channels
                </div>
                <div className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <div className="px-2.5 py-1.5 rounded-lg bg-brand-50/70 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300">
                    # general
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg"># announcements</div>
                  <div className="px-2.5 py-1.5 rounded-lg"># team-launch</div>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <span>Invited Collaborators</span>
                  <span>{inviteEmails.length}</span>
                </div>
                {inviteEmails.length > 0 ? (
                  <div className="space-y-1.5">
                    {inviteEmails.slice(0, 4).map((inv) => (
                      <div key={inv} className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <span className="h-6 w-6 rounded-full bg-slate-200 dark:bg-slate-700 text-[10px] font-bold flex items-center justify-center uppercase">
                          {inv.slice(0, 1)}
                        </span>
                        <span className="truncate">{inv}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Teammates you add in Stage 3 will appear here and receive an email invite.
                  </p>
                )}
              </div>
            </div>
          </div>
        </aside>
      </main>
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
          <p className="mt-1 text-xs text-slate-500">Enter the 8-character OTP sent to your email.</p>
        </div>
        {devCode && (
          <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-xs text-brand-700 dark:text-brand-300 flex items-center justify-between gap-2">
            <span>
              Verification code (SMTP not configured yet): <strong className="font-mono">{devCode}</strong>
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
          <Input
            label="8-character OTP code"
            required
            maxLength={8}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
            placeholder="A7K9P2X4"
          />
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
