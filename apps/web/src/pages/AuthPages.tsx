import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  MailCheck,
  ShieldCheck,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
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

        <div className="flex items-center gap-2 text-xs sm:text-sm">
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

          <GoogleAuthSection inviteToken={inviteToken} onError={setError} />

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
          </form>

          <p className="mt-5 text-center text-xs text-slate-500">
            Don&apos;t have an account?{' '}
            <Link to="/register" className="text-brand-600 font-semibold hover:underline">
              Sign up
            </Link>
          </p>
        </Card>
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

  // Inline 8-character email OTP verification state
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpChallengeToken, setOtpChallengeToken] = useState('');
  const [otpSentToEmail, setOtpSentToEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpDevPreview, setOtpDevPreview] = useState<string | undefined>();
  const [verifiedEmailToken, setVerifiedEmailToken] = useState('');
  const [verifiedEmailAddress, setVerifiedEmailAddress] = useState('');

  const normalizedEmail = form.email.trim().toLowerCase();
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
      const res = await apiRequest<{
        sent: boolean;
        challengeToken: string;
        emailVerification?: { delivered?: boolean; previewCode?: string };
      }>('/auth/signup-otp/send', {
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
      const res = await apiRequest<{ verified: boolean; verifiedEmailToken: string }>(
        '/auth/signup-otp/verify',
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
      setOtpChallengeToken('');
      setOtpDevPreview(undefined);
      toast('Email verified with 8-character OTP!', 'success');
    } catch (err: unknown) {
      setError((err as { message?: string }).message || 'Invalid 8-character OTP code.');
    } finally {
      setOtpVerifying(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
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
          ...(isEmailVerified ? { verifiedEmailToken } : {}),
        }),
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
      if (res.user.emailVerified || res.emailVerification?.alreadyVerified) {
        toast('Email verified & workspace created! Welcome to OllySpace.', 'success');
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

  return (
    <div className="min-h-screen w-full flex flex-col bg-white dark:bg-slate-950">
      <AuthTopNav mode="register" />

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-lg rounded-2xl p-6 sm:p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-center mb-6">
            <Link to="/" className="inline-flex justify-center">
              <BrandLogo size="lg" />
            </Link>
            <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">
              Create your OllySpace workspace
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Free for teams up to 15 members · Verify email with 8-character OTP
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

          <GoogleAuthSection inviteToken={inviteToken} onError={setError} />

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email + Inline Verify Email (8-char OTP) */}
            <div className="space-y-2 rounded-xl p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="signup-email"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Email address (Gmail or Work)
                </label>
                {isEmailVerified ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" /> Verified
                  </span>
                ) : isOtpOpen ? (
                  <span className="text-[11px] font-semibold text-brand-600">
                    8-char OTP sent
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500">8-char OTP verification</span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="signup-email"
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  placeholder="you@gmail.com or name@company.com"
                  className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 outline-none"
                />
                <Button
                  type="button"
                  variant={isEmailVerified ? 'secondary' : 'primary'}
                  loading={otpSending}
                  disabled={isEmailVerified}
                  onClick={() => void handleSendSignupOtp()}
                  className={
                    isEmailVerified
                      ? 'h-10 shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-600 text-white'
                      : 'h-10 shrink-0 rounded-lg'
                  }
                >
                  <MailCheck className="h-4 w-4" />
                  {isEmailVerified ? 'Verified' : isOtpOpen ? 'Resend OTP' : 'Verify Email'}
                </Button>
              </div>

              {isOtpOpen && (
                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span>
                      Enter the <strong>8-character OTP</strong> sent to{' '}
                      <strong className="text-slate-900 dark:text-white">{otpSentToEmail}</strong>
                    </span>
                    <span className="font-mono font-semibold text-brand-600">
                      {otpCode.length}/8
                    </span>
                  </div>

                  {otpDevPreview && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-brand-50 dark:bg-brand-950/50 text-[11px] text-brand-700 dark:text-brand-300">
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
                      className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm font-bold tracking-[0.25em] text-center uppercase text-slate-900 dark:text-white focus:border-brand-500 outline-none"
                    />
                    <Button
                      type="button"
                      loading={otpVerifying}
                      onClick={() => void handleConfirmSignupOtp()}
                      className="h-10 shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                    >
                      Confirm OTP
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <Input
                id="signup-fullname"
                label="Full name"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Jordan Taylor"
              />
              <Input
                id="signup-company"
                label="Company name"
                required
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                placeholder="Acme Corp"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <Input
                id="signup-workspace"
                label="Workspace name"
                required
                value={form.workspaceName}
                onChange={(e) => setForm({ ...form, workspaceName: e.target.value })}
                placeholder="Acme HQ"
              />
              <Input
                id="signup-country"
                label="Country"
                required
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
              />
            </div>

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

            <Button type="submit" loading={loading} className="w-full h-11 rounded-xl">
              Create Workspace <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-500">
            Already have an account?{' '}
            <Link to="/login" className="text-brand-600 font-semibold hover:underline">
              Sign in
            </Link>
          </p>
        </Card>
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
