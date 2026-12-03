import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { Button, Card, Input, useToast } from '@/components/ui/Primitives';
import { apiRequest } from '@/lib/api';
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

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const { toast } = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
      toast('Signed in to Olly', 'success');
      navigate('/app');
    } catch (err: unknown) {
      const apiErr = err as { code?: string; message?: string };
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
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <Card className="w-full max-w-md p-7">
        <div className="text-center mb-6">
          <Link to="/" className="inline-block">
            <BrandLogo size="lg" />
          </Link>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">Sign in to Olly</h1>
          <p className="mt-1 text-sm text-slate-500">Enter your work email and password</p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Email address"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com or you@gmail.com"
          />
          <div className="relative">
            <Input
              label="Password"
              type={showPw ? 'text' : 'password'}
              required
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
              label="MFA Code"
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

          <Button type="submit" loading={loading} className="w-full">
            Sign in
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          New to Olly?{' '}
          <Link to="/register" className="text-brand-600 font-semibold hover:underline">
            Create a workspace
          </Link>
        </p>
      </Card>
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
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4 py-10">
      <Card className="w-full max-w-lg p-7">
        <div className="text-center mb-6">
          <Link to="/" className="inline-block">
            <BrandLogo size="lg" />
          </Link>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">
            Create your Olly workspace
          </h1>
          <p className="mt-1 text-sm text-slate-500">Free for teams up to 15 members</p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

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
              label="Work email"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="jordan@company.com"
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
  );
}

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const user = useAuthStore((s) => s.user);
  const [email, setEmail] = useState(user?.email || '');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | undefined>(undefined);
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
      toast('Email verified! Welcome to Olly.', 'success');
      navigate('/app');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Verification failed', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function resend() {
    try {
      const res = await apiRequest<{ emailVerification?: { previewCode?: string } }>(
        '/auth/resend-otp',
        { method: 'POST', workspaceId: null, body: JSON.stringify({ email }) }
      );
      setDevCode(res.emailVerification?.previewCode);
      toast('Verification OTP dispatched', 'success');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Could not resend code', 'error');
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <Card className="w-full max-w-md p-7 space-y-5">
        <div className="text-center">
          <ShieldCheck className="h-10 w-10 text-brand-600 mx-auto" />
          <h1 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">Verify your email</h1>
          <p className="mt-1 text-xs text-slate-500">Enter the 6-digit OTP sent to your work email.</p>
        </div>
        {devCode && (
          <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-xs text-brand-700 dark:text-brand-300">
            Dev email preview OTP: <strong>{devCode}</strong>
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
        <div className="text-center">
          <CheckCircle2 className="h-9 w-9 text-brand-600 mx-auto" />
          <h1 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">Reset password</h1>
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
