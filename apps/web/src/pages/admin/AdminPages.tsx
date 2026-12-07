import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Shield,
  Users,
  Building2,
  Hash,
  KeyRound,
  Lock,
  FileSearch,
  CreditCard,
  BarChart3,
  ArrowLeft,
  Download,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuthStore } from '@/stores/authStore';
import { Badge, Button, Card, Input, useToast } from '@/components/ui/Primitives';

export function AdminLayout() {
  const nav = [
    { to: '/admin', label: 'Overview', icon: <Shield className="h-4 w-4" />, end: true },
    { to: '/admin/members', label: 'Members & Groups', icon: <Users className="h-4 w-4" /> },
    { to: '/admin/workspaces', label: 'Workspace Profile', icon: <Building2 className="h-4 w-4" /> },
    { to: '/admin/channels', label: 'Channels', icon: <Hash className="h-4 w-4" /> },
    { to: '/admin/roles', label: 'Roles & RBAC', icon: <KeyRound className="h-4 w-4" /> },
    { to: '/admin/security', label: 'Security & Retention', icon: <Lock className="h-4 w-4" /> },
    { to: '/admin/audit-logs', label: 'Audit Logs', icon: <FileSearch className="h-4 w-4" /> },
    { to: '/admin/billing', label: 'Billing & Plans', icon: <CreditCard className="h-4 w-4" /> },
    { to: '/admin/analytics', label: 'Analytics', icon: <BarChart3 className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950">
      <aside className="w-full md:w-64 bg-slate-950 text-slate-200 p-4 flex flex-col gap-4 shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BrandLogo size="sm" lightText />
            <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-brand-600/30 text-brand-300">
              Admin
            </span>
          </div>
          <Link to="/app" className="text-xs text-slate-400 hover:text-white flex items-center gap-1">
            <ArrowLeft className="h-3.5 w-3.5" /> App
          </Link>
        </div>
        <nav className="flex md:flex-col gap-1 overflow-x-auto">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap ${
                  isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-slate-900'
                }`
              }
            >
              {n.icon}
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}

export function AdminOverviewPage() {
  const [overview, setOverview] = useState<{
    totalMembers: number;
    activeUsersOnline: number;
    totalChannels: number;
    totalMessages: number;
    storageBytes: number;
    activeIntegrations: number;
    pendingInvites: number;
    totalTasks: number;
    completedTasks: number;
    workflowRuns: number;
    subscription?: { planId: string; status: string };
  } | null>(null);

  useEffect(() => {
    void apiRequest<NonNullable<typeof overview>>('/admin/overview').then(setOverview);
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Administrator Overview</h1>
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            ['Total Members', overview.totalMembers],
            ['Online Now', overview.activeUsersOnline],
            ['Channels', overview.totalChannels],
            ['Total Messages', overview.totalMessages],
            ['Storage Used', `${(overview.storageBytes / (1024 * 1024)).toFixed(2)} MB`],
            ['Active Integrations', overview.activeIntegrations],
            ['Pending Invites', overview.pendingInvites],
            ['Workflow Executions', overview.workflowRuns],
            ['Tasks Completed', `${overview.completedTasks} / ${overview.totalTasks}`],
            ['Subscription Plan', `${overview.subscription?.planId || 'free'} (${overview.subscription?.status || 'active'})`],
          ].map(([label, val]) => (
            <Card key={String(label)} className="p-4">
              <div className="text-xs text-slate-500">{label}</div>
              <div className="text-xl font-bold mt-1 capitalize">{val}</div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function AdminMembersPage() {
  const { toast } = useToast();
  const wsId = useAuthStore((s) => s.activeWorkspaceId);
  const [members, setMembers] = useState<Array<{
    id: string;
    userId: string;
    isDeactivated: boolean;
    role: { id: string; name: string };
    user: { id: string; fullName: string; email: string };
  }>>([]);
  const [roles, setRoles] = useState<Array<{ id: string; name: string }>>([]);
  const [groups, setGroups] = useState<Array<{
    id: string;
    name: string;
    handle: string;
    members: Array<{ userId: string; user: { id: string; fullName: string; email: string } }>;
  }>>([]);
  const [groupName, setGroupName] = useState('');
  const [groupHandle, setGroupHandle] = useState('');
  const [groupMemberIds, setGroupMemberIds] = useState<string[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'member' | 'admin' | 'guest'>('member');
  const [addedResult, setAddedResult] = useState<{
    email: string;
    starterPassword?: string;
    emailDelivered?: boolean;
  } | null>(null);

  async function load() {
    if (!wsId) return;
    const [m, r, g] = await Promise.all([
      apiRequest<typeof members>(`/workspaces/${wsId}/members`),
      apiRequest<{ roles: typeof roles }>('/admin/roles'),
      apiRequest<typeof groups>(`/workspaces/${wsId}/groups`),
    ]);
    setMembers(m);
    setRoles(r.roles);
    setGroups(g);
    setSelectedGroupId((prev) => (prev && g.some((x) => x.id === prev) ? prev : g[0]?.id || null));
  }

  useEffect(() => {
    void load();
  }, [wsId]);

  const ownerCount = members.filter((m) => m.role.name === 'owner' && !m.isDeactivated).length;
  const activeGroup = groups.find((g) => g.id === selectedGroupId) || null;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Members &amp; User Groups</h1>

      <Card className="p-5 space-y-3">
        <h2 className="font-semibold text-base">Add Teammate Directly by Email (Personal Gmail or Work)</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const res = await apiRequest<{
                member: { user: { email: string; fullName: string } };
                starterPassword?: string;
                emailResult?: { delivered?: boolean };
              }>(
                `/workspaces/${wsId}/members/direct-add`,
                {
                  method: 'POST',
                  body: JSON.stringify({ email: newEmail, fullName: newName || undefined, roleName: newRole }),
                }
              );
              setAddedResult({
                email: res.member.user.email,
                starterPassword: res.starterPassword,
                emailDelivered: Boolean(res.emailResult?.delivered),
              });
              setNewEmail('');
              setNewName('');
              toast(
                res.emailResult?.delivered
                  ? `${res.member.user.fullName} added and confirmation email sent`
                  : `${res.member.user.fullName} added to workspace`,
                'success'
              );
              void load();
            } catch (err: unknown) {
              toast((err as { message?: string }).message || 'Failed to add member', 'error');
            }
          }}
          className="grid sm:grid-cols-4 gap-2 items-end"
        >
          <Input label="Email ID" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="teammate@gmail.com" />
          <Input label="Name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Jordan Taylor" />
          <div>
            <label className="block text-xs font-medium mb-1">Role</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'member' | 'admin' | 'guest')}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="member">Member</option>
              <option value="admin">Admin</option>
              <option value="guest">Guest</option>
            </select>
          </div>
          <Button type="submit" className="h-10">Add Member</Button>
        </form>
        {addedResult && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs space-y-1">
            <div>
              Added <strong>{addedResult.email}</strong>.{' '}
              {addedResult.emailDelivered
                ? 'Confirmation email sent.'
                : 'SMTP not configured yet — share starter credentials or have them click Continue with Google:'}
            </div>
            {addedResult.starterPassword && (
              <div>
                Starter password: <code>{addedResult.starterPassword}</code>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card className="divide-y divide-slate-200 dark:divide-slate-800">
        {members.map((m) => {
          const isSoleOwner = m.role.name === 'owner' && ownerCount <= 1;
          return (
            <div key={m.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <div className="font-semibold flex items-center gap-2">
                  <span>{m.user.fullName}</span>
                  <Badge variant={m.role.name === 'owner' || m.role.name === 'admin' ? 'brand' : 'neutral'}>
                    {m.role.name}
                  </Badge>
                  {m.isDeactivated && <Badge variant="danger">Deactivated</Badge>}
                </div>
                <div className="text-xs text-slate-500">{m.user.email}</div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label={`Role for ${m.user.fullName}`}
                  disabled={isSoleOwner}
                  value={m.role.id}
                  onChange={async (e) => {
                    try {
                      await apiRequest(`/workspaces/${wsId}/members/${m.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ roleId: e.target.value }),
                      });
                      toast('Role updated', 'success');
                      void load();
                    } catch (err: unknown) {
                      toast((err as { message?: string }).message || 'Cannot change role', 'error');
                    }
                  }}
                  className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-transparent text-xs disabled:opacity-50"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                {!isSoleOwner && (
                  <Button
                    size="sm"
                    variant={m.isDeactivated ? 'outline' : 'danger'}
                    onClick={async () => {
                      await apiRequest(`/workspaces/${wsId}/members/${m.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isDeactivated: !m.isDeactivated }),
                      });
                      toast(m.isDeactivated ? 'Member reactivated' : 'Member deactivated', 'info');
                      void load();
                    }}
                  >
                    {m.isDeactivated ? 'Reactivate' : 'Deactivate'}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </Card>

      <Card className="p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-base">User Groups (@mentions)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Create an @mention group (e.g. <code>@team</code>) so mentioning it in any channel notifies all members in the group. Click any group below to add/remove members.
          </p>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const created = await apiRequest<{ id: string }>(`/workspaces/${wsId}/groups`, {
              method: 'POST',
              body: JSON.stringify({ name: groupName, handle: groupHandle, memberIds: groupMemberIds }),
            });
            setGroupName('');
            setGroupHandle('');
            setGroupMemberIds([]);
            setSelectedGroupId(created.id);
            toast('User group created', 'success');
            void load();
          }}
          className="space-y-3"
        >
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-[160px]">
              <Input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Group name (e.g. Engineering)" required />
            </div>
            <div className="flex-1 min-w-[140px]">
              <Input value={groupHandle} onChange={(e) => setGroupHandle(e.target.value)} placeholder="Handle (e.g. eng)" required />
            </div>
            <Button type="submit">Create Group</Button>
          </div>
          {members.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 font-medium">Include members:</span>
              {members.map((m) => (
                <label
                  key={m.userId}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={groupMemberIds.includes(m.userId)}
                    onChange={(e) =>
                      setGroupMemberIds((prev) =>
                        e.target.checked ? [...prev, m.userId] : prev.filter((id) => id !== m.userId)
                      )
                    }
                  />
                  <span>{m.user.fullName}</span>
                </label>
              ))}
            </div>
          )}
        </form>
        <div className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setSelectedGroupId(selectedGroupId === g.id ? null : g.id)}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition ${
                selectedGroupId === g.id
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800'
              }`}
            >
              @{g.handle} ({g.members.length})
            </button>
          ))}
        </div>

        {activeGroup && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">
                Manage Members for {activeGroup.name} (@{activeGroup.handle})
              </div>
              <Button
                size="sm"
                variant="danger"
                onClick={async () => {
                  await apiRequest(`/workspaces/${wsId}/groups/${activeGroup.id}`, { method: 'DELETE' });
                  setSelectedGroupId(null);
                  toast('Group deleted', 'info');
                  void load();
                }}
              >
                Delete Group
              </Button>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {members.map((m) => {
                const inGroup = activeGroup.members.some((gm) => gm.userId === m.userId);
                return (
                  <label
                    key={m.userId}
                    className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                  >
                    <span>
                      <strong>{m.user.fullName}</strong> ({m.user.email})
                    </span>
                    <input
                      type="checkbox"
                      checked={inGroup}
                      onChange={async (e) => {
                        if (e.target.checked) {
                          await apiRequest(`/workspaces/${wsId}/groups/${activeGroup.id}/members`, {
                            method: 'POST',
                            body: JSON.stringify({ userId: m.userId }),
                          });
                        } else {
                          await apiRequest(`/workspaces/${wsId}/groups/${activeGroup.id}/members/${m.userId}`, {
                            method: 'DELETE',
                          });
                        }
                        void load();
                      }}
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

export function AdminWorkspacePage() {
  const { toast } = useToast();
  const wsId = useAuthStore((s) => s.activeWorkspaceId);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!wsId) return;
    void apiRequest<{ name: string; description?: string }>(`/workspaces/${wsId}`).then((ws) => {
      setName(ws.name);
      setDescription(ws.description || '');
    });
  }, [wsId]);

  return (
    <div className="space-y-6 max-w-2xl">
      <h1 className="text-2xl font-bold">Workspace Settings & Export</h1>
      <Card className="p-6 space-y-4">
        <Input label="Workspace name" value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="flex gap-3">
          <Button
            onClick={async () => {
              await apiRequest(`/workspaces/${wsId}`, {
                method: 'PATCH',
                body: JSON.stringify({ name, description }),
              });
              await useAuthStore.getState().loadMe();
              toast('Workspace updated', 'success');
            }}
          >
            Save Changes
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              const data = await apiRequest(`/workspaces/${wsId}/export`);
              const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `olly-workspace-export-${wsId}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            <Download className="h-4 w-4" /> Export Workspace JSON
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function AdminChannelsPage() {
  const { toast } = useToast();
  const [channels, setChannels] = useState<Array<{ id: string; name: string; type: string; isPrivate: boolean; isArchived: boolean; _count: { members: number; messages: number } }>>([]);

  async function load() {
    const res = await apiRequest<typeof channels>('/channels?archived=true');
    setChannels(res);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Channel Governance</h1>
      <Card className="divide-y divide-slate-200 dark:divide-slate-800">
        {channels.map((ch) => (
          <div key={ch.id} className="p-4 flex items-center justify-between text-sm">
            <div>
              <div className="font-semibold">
                #{ch.name} <Badge variant="neutral">{ch.type}</Badge>{' '}
                {ch.isArchived && <Badge variant="warning">Archived</Badge>}
              </div>
              <div className="text-xs text-slate-500">
                {ch._count.members} members · {ch._count.messages} messages
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await apiRequest(`/channels/${ch.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isArchived: !ch.isArchived }),
                  });
                  toast('Channel updated', 'info');
                  void load();
                }}
              >
                {ch.isArchived ? 'Unarchive' : 'Archive'}
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={async () => {
                  await apiRequest(`/channels/${ch.id}`, { method: 'DELETE' });
                  toast('Channel deleted', 'info');
                  void load();
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}

export function AdminRolesPage() {
  const { toast } = useToast();
  const [roles, setRoles] = useState<Array<{ id: string; name: string; description: string; isSystem: boolean; permissions: Array<{ permission: { key: string } }> }>>([]);
  const [allPerms, setAllPerms] = useState<Array<{ id: string; key: string }>>([]);
  const [newRoleName, setNewRoleName] = useState('');
  const [selectedPerms, setSelectedPerms] = useState<string[]>([]);

  async function load() {
    const res = await apiRequest<{ roles: typeof roles; permissions: typeof allPerms }>('/admin/roles');
    setRoles(res.roles);
    setAllPerms(res.permissions);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Roles & RBAC Permissions</h1>
      <div className="grid md:grid-cols-2 gap-4">
        {roles.map((r) => (
          <Card key={r.id} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold capitalize">{r.name}</span>
              {r.isSystem && <Badge variant="brand">System</Badge>}
            </div>
            <div className="flex flex-wrap gap-1">
              {r.permissions.map((rp) => (
                <Badge key={rp.permission.key}>{rp.permission.key}</Badge>
              ))}
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-5 space-y-4">
        <h2 className="font-semibold">Create Custom Role</h2>
        <Input label="Role name" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="e.g. moderator" />
        <div className="grid sm:grid-cols-3 gap-2 text-xs">
          {allPerms.map((p) => (
            <label key={p.id} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={selectedPerms.includes(p.key)}
                onChange={(e) =>
                  setSelectedPerms((prev) =>
                    e.target.checked ? [...prev, p.key] : prev.filter((k) => k !== p.key)
                  )
                }
              />
              {p.key}
            </label>
          ))}
        </div>
        <Button
          onClick={async () => {
            await apiRequest('/admin/roles', {
              method: 'POST',
              body: JSON.stringify({ name: newRoleName, permissionKeys: selectedPerms }),
            });
            setNewRoleName('');
            setSelectedPerms([]);
            toast('Custom role created', 'success');
            void load();
          }}
        >
          Create Role
        </Button>
      </Card>
    </div>
  );
}

export function AdminSecurityPage() {
  const { toast } = useToast();
  const wsId = useAuthStore((s) => s.activeWorkspaceId);
  const [policy, setPolicy] = useState({
    requireMfa: false,
    allowedDomains: [] as string[],
    minPasswordLength: 8,
    retentionDays: 365,
    maxUploadMb: 25,
    allowExternalSharing: true,
    aiEnabled: true,
  });
  const [domainsText, setDomainsText] = useState('');

  useEffect(() => {
    if (!wsId) return;
    void apiRequest<{ securityPolicyJson?: string }>(`/workspaces/${wsId}`).then((ws) => {
      if (ws.securityPolicyJson) {
        try {
          const parsed = JSON.parse(ws.securityPolicyJson!) as typeof policy;
          setPolicy((prev) => ({ ...prev, ...parsed }));
          setDomainsText((parsed.allowedDomains || []).join(', '));
        } catch {
          // ignore
        }
      }
    });
  }, [wsId]);

  return (
    <div className="space-y-6 max-w-2xl">
      <h1 className="text-2xl font-bold">Security & Data Retention</h1>
      <Card className="p-6 space-y-4">
        <label className="flex items-center justify-between text-sm">
          <span>Require MFA for workspace members</span>
          <input type="checkbox" checked={policy.requireMfa} onChange={(e) => setPolicy({ ...policy, requireMfa: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between text-sm">
          <span>Enable OllySpace AI Assistant for workspace</span>
          <input type="checkbox" checked={policy.aiEnabled} onChange={(e) => setPolicy({ ...policy, aiEnabled: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between text-sm">
          <span>Allow external file sharing</span>
          <input type="checkbox" checked={policy.allowExternalSharing} onChange={(e) => setPolicy({ ...policy, allowExternalSharing: e.target.checked })} />
        </label>
        <Input
          label="Allowed email domains (comma-separated, leave blank for all)"
          value={domainsText}
          onChange={(e) => setDomainsText(e.target.value)}
          placeholder="e.g. company.com, gmail.com"
        />
        <Input label="Minimum password length" type="number" min={8} max={64} value={policy.minPasswordLength} onChange={(e) => setPolicy({ ...policy, minPasswordLength: Number(e.target.value) })} />
        <Input label="Data retention period (days)" type="number" value={policy.retentionDays} onChange={(e) => setPolicy({ ...policy, retentionDays: Number(e.target.value) })} />
        <Input label="Max file upload size (MB)" type="number" value={policy.maxUploadMb} onChange={(e) => setPolicy({ ...policy, maxUploadMb: Number(e.target.value) })} />
        <Button
          onClick={async () => {
            const allowedDomains = domainsText
              .split(',')
              .map((d) => d.trim().toLowerCase())
              .filter(Boolean);
            await apiRequest('/admin/security-policy', {
              method: 'PUT',
              body: JSON.stringify({ ...policy, allowedDomains }),
            });
            toast('Security policy saved', 'success');
          }}
        >
          Save Security Policy
        </Button>
      </Card>
    </div>
  );
}

export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<Array<{ id: string; action: string; targetType: string; targetId?: string; ipAddress?: string; createdAt: string; actor?: { fullName: string; email: string } | null }>>([]);
  const [filterText, setFilterText] = useState('');

  useEffect(() => {
    void apiRequest<typeof logs>('/admin/audit-logs').then(setLogs);
  }, []);

  const filteredLogs = filterText.trim()
    ? logs.filter(
        (l) =>
          l.action.toLowerCase().includes(filterText.toLowerCase()) ||
          (l.actor?.fullName || '').toLowerCase().includes(filterText.toLowerCase()) ||
          l.targetType.toLowerCase().includes(filterText.toLowerCase())
      )
    : logs;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Audit Logs</h1>
        <div className="w-64">
          <Input value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder="Filter by action or actor..." />
        </div>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-100 dark:bg-slate-900 text-slate-500 uppercase">
            <tr>
              <th className="p-3">Timestamp</th>
              <th className="p-3">Actor</th>
              <th className="p-3">Action</th>
              <th className="p-3">Target</th>
              <th className="p-3">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredLogs.map((l) => (
              <tr key={l.id}>
                <td className="p-3 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                <td className="p-3">{l.actor?.fullName || 'System'}</td>
                <td className="p-3 font-mono">{l.action}</td>
                <td className="p-3">{l.targetType}</td>
                <td className="p-3">{l.ipAddress || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export function AdminBillingPage() {
  const { toast } = useToast();
  const [billing, setBilling] = useState<{
    plans: Array<{ id: string; name: string; monthlyPriceCents: number; annualPriceCents: number; maxMembers: number; maxStorageMb: number; features: string[] }>;
    subscription?: { planId: string; status: string; billingCycle: string };
    payments: Array<{ id: string; amountCents: number; currency: string; status: string; createdAt: string }>;
    invoices: Array<{ id: string; invoiceNumber: string; amountCents: number; status: string; createdAt: string }>;
    usage: { members: number; storageBytes: number };
    stripeConfigured: boolean;
  } | null>(null);

  async function load() {
    const res = await apiRequest<NonNullable<typeof billing>>('/billing');
    setBilling(res);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Billing & Subscription</h1>
          <p className="text-xs text-slate-500">
            {billing?.stripeConfigured
              ? 'Stripe payment verification active.'
              : 'Stripe credentials (STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET) not configured; paid checkouts require server Stripe configuration.'}
          </p>
        </div>
        {billing?.subscription && (
          <Badge variant="brand">Current Plan: {billing.subscription.planId}</Badge>
        )}
      </div>

      {billing && (
        <>
          <Card className="p-4 flex flex-wrap gap-6 text-sm">
            <div>Seats used: <strong>{billing.usage.members}</strong></div>
            <div>Storage used: <strong>{(billing.usage.storageBytes / (1024 * 1024)).toFixed(2)} MB</strong></div>
          </Card>

          <div className="grid md:grid-cols-3 lg:grid-cols-5 gap-4">
            {billing.plans.map((p) => {
              const isCurrent = billing.subscription?.planId === p.id;
              return (
                <Card key={p.id} className={`p-4 flex flex-col justify-between ${isCurrent ? 'border-brand-500' : ''}`}>
                  <div>
                    <h3 className="font-semibold">{p.name}</h3>
                    <div className="text-2xl font-bold mt-2">${(p.monthlyPriceCents / 100).toFixed(0)}/mo</div>
                    <ul className="mt-3 space-y-1 text-xs text-slate-500">
                      {p.features.map((f) => <li key={f}>• {f}</li>)}
                    </ul>
                  </div>
                  <Button
                    size="sm"
                    className="mt-4 w-full"
                    variant={isCurrent ? 'outline' : 'primary'}
                    disabled={isCurrent}
                    onClick={async () => {
                      try {
                        const res = await apiRequest<{ checkoutUrl?: string }>('/billing/change-plan', {
                          method: 'POST',
                          body: JSON.stringify({ planId: p.id, billingCycle: 'monthly' }),
                        });
                        if (res.checkoutUrl) {
                          window.location.href = res.checkoutUrl;
                        } else {
                          toast(`Switched to ${p.name}`, 'success');
                          void load();
                        }
                      } catch (err: unknown) {
                        toast((err as { message?: string }).message || 'Unable to change plan', 'error');
                      }
                    }}
                  >
                    {isCurrent ? 'Current Plan' : `Select ${p.name}`}
                  </Button>
                </Card>
              );
            })}
          </div>

          <Card className="p-5 space-y-3">
            <h2 className="font-semibold text-sm">Payment &amp; Invoice History</h2>
            {billing.payments.length === 0 && billing.invoices.length === 0 ? (
              <p className="text-xs text-slate-500">No paid transactions or invoices recorded yet (running on Free tier).</p>
            ) : (
              <div className="space-y-2 text-xs">
                {billing.payments.map((pay) => (
                  <div key={pay.id} className="flex justify-between p-2 rounded bg-slate-50 dark:bg-slate-900">
                    <span>Payment ({pay.status})</span>
                    <span>${(pay.amountCents / 100).toFixed(2)} {pay.currency.toUpperCase()}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
