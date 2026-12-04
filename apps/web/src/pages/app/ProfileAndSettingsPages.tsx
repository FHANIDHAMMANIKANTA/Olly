import React, { useEffect, useState } from 'react';
import { Shield, Smartphone, Bell, Palette, User, LogOut } from 'lucide-react';
import { apiRequest, appPath } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { Avatar, Badge, Button, Card, Input, useToast } from '@/components/ui/Primitives';

export function ProfilePage() {
  const { toast } = useToast();
  const user = useAuthStore((s) => s.user);
  const loadMe = useAuthStore((s) => s.loadMe);

  const [form, setForm] = useState({
    fullName: user?.fullName || '',
    displayName: user?.displayName || '',
    jobTitle: user?.jobTitle || '',
    department: user?.department || '',
    location: user?.location || '',
    phone: user?.phone || '',
    timezone: user?.timezone || 'UTC',
    aboutMe: user?.aboutMe || '',
  });
  const [statusText, setStatusText] = useState(user?.statuses?.[0]?.text || '');
  const [statusEmoji, setStatusEmoji] = useState(user?.statuses?.[0]?.emoji || '💻');
  const [saving, setSaving] = useState(false);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/users/me/profile', {
        method: 'PATCH',
        workspaceId: null,
        body: JSON.stringify(form),
      });
      await loadMe();
      toast('Profile updated', 'success');
    } finally {
      setSaving(false);
    }
  }

  async function saveCustomStatus(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/users/me/presence', {
      method: 'PUT',
      workspaceId: null,
      body: JSON.stringify({
        status: user?.presence?.status || 'active',
        customText: statusText || null,
        customEmoji: statusEmoji,
      }),
    });
    await loadMe();
    toast('Custom status updated', 'success');
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl mx-auto w-full space-y-6">
      <div className="flex items-center gap-4">
        <Avatar name={user?.fullName || 'User'} size="lg" presence={user?.presence?.status || 'active'} />
        <div>
          <h1 className="text-2xl font-bold">{user?.fullName}</h1>
          <p className="text-sm text-slate-500">{user?.jobTitle || 'Team Member'} · {user?.email}</p>
        </div>
      </div>

      <Card className="p-5">
        <h2 className="font-semibold text-sm mb-3">Custom Status</h2>
        <form onSubmit={saveCustomStatus} className="flex flex-wrap gap-2">
          <select
            value={statusEmoji}
            onChange={(e) => setStatusEmoji(e.target.value)}
            className="h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            {['💻', '📅', '🏡', '🌴', '🎯', '🎧'].map((em) => (
              <option key={em} value={em}>{em}</option>
            ))}
          </select>
          <div className="flex-1 min-w-[200px]">
            <Input value={statusText} onChange={(e) => setStatusText(e.target.value)} placeholder="e.g. Working from home, Focus time..." />
          </div>
          <Button type="submit">Update Status</Button>
        </form>
      </Card>

      <Card className="p-6">
        <h2 className="font-semibold text-base mb-4 flex items-center gap-2">
          <User className="h-4 w-4 text-brand-500" /> Personal Information
        </h2>
        <form onSubmit={saveProfile} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Input label="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            <Input label="Display name (@handle)" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
            <Input label="Job title" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} />
            <Input label="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
            <Input label="Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            <Input label="Phone (optional)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <Input label="Time zone" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
          <div>
            <label className="block text-xs font-medium mb-1">About me</label>
            <textarea
              rows={3}
              value={form.aboutMe}
              onChange={(e) => setForm({ ...form, aboutMe: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-sm"
            />
          </div>
          <Button type="submit" loading={saving}>Save Profile</Button>
        </form>
      </Card>
    </div>
  );
}

export function SettingsPage() {
  const { toast } = useToast();
  const { theme, setTheme, compactMode, setCompactMode, user, loadMe } = useAuthStore();
  const [sessions, setSessions] = useState<Array<{ id: string; userAgent?: string; ipAddress?: string; current: boolean; lastActiveAt: string }>>([]);
  const [prefs, setPrefs] = useState({ inAppEnabled: true, browserEnabled: true, emailEnabled: true, soundEnabled: true, dndEnabled: false });

  async function load() {
    const [sess, np] = await Promise.all([
      apiRequest<typeof sessions>('/auth/sessions', { workspaceId: null }),
      apiRequest<typeof prefs>('/notifications/preferences'),
    ]);
    setSessions(sess);
    setPrefs(np);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl mx-auto w-full space-y-6">
      <h1 className="text-2xl font-bold">Personal Settings</h1>

      <Card className="p-6 space-y-4">
        <h2 className="font-semibold flex items-center gap-2"><Palette className="h-4 w-4 text-brand-500" /> Appearance</h2>
        <div className="flex flex-wrap gap-2">
          {(['light', 'dark', 'system'] as const).map((t) => (
            <Button key={t} size="sm" variant={theme === t ? 'primary' : 'outline'} onClick={() => setTheme(t)}>
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={compactMode} onChange={(e) => setCompactMode(e.target.checked)} />
          Compact message density
        </label>
      </Card>

      <Card className="p-6 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><Bell className="h-4 w-4 text-brand-500" /> Notification Preferences</h2>
        {(
          [
            ['inAppEnabled', 'In-app real-time notifications'],
            ['browserEnabled', 'Browser desktop notifications'],
            ['emailEnabled', 'Email notifications'],
            ['soundEnabled', 'Notification sounds'],
            ['dndEnabled', 'Do Not Disturb'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-center justify-between text-sm py-1">
            <span>{label}</span>
            <input
              type="checkbox"
              checked={prefs[key]}
              onChange={async (e) => {
                const next = { ...prefs, [key]: e.target.checked };
                setPrefs(next);
                await apiRequest('/notifications/preferences', { method: 'PUT', body: JSON.stringify({ [key]: e.target.checked }) });
                toast('Preferences saved', 'success');
              }}
            />
          </label>
        ))}
      </Card>

      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold flex items-center gap-2"><Shield className="h-4 w-4 text-brand-500" /> Security & MFA</h2>
          <Button
            size="sm"
            variant={user?.mfaEnabled ? 'danger' : 'outline'}
            onClick={async () => {
              const res = await apiRequest<{ mfaEnabled: boolean; recoveryOrPinCode?: string }>('/auth/mfa/toggle', {
                method: 'POST',
                workspaceId: null,
                body: JSON.stringify({ enabled: !user?.mfaEnabled }),
              });
              await loadMe();
              toast(
                res.mfaEnabled
                  ? `MFA enabled! Code: ${res.recoveryOrPinCode}`
                  : 'MFA disabled',
                'info'
              );
            }}
          >
            {user?.mfaEnabled ? 'Disable MFA' : 'Enable MFA'}
          </Button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase text-slate-500">Active Sessions</h3>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await apiRequest('/auth/logout-all', { method: 'POST', workspaceId: null });
                window.location.href = appPath('/login');
              }}
            >
              <LogOut className="h-3.5 w-3.5" /> Logout all devices
            </Button>
          </div>
          {sessions.map((s) => (
            <div key={s.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <Smartphone className="h-4 w-4 text-slate-400 shrink-0" />
                <div className="truncate">
                  <div className="font-medium truncate">{s.userAgent || 'Browser Session'}</div>
                  <div className="text-slate-400">{s.ipAddress || 'localhost'} · {new Date(s.lastActiveAt).toLocaleString()}</div>
                </div>
              </div>
              {s.current ? (
                <Badge variant="success">Current</Badge>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await apiRequest(`/auth/sessions/${s.id}`, { method: 'DELETE', workspaceId: null });
                    void load();
                  }}
                >
                  Revoke
                </Button>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
