import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Home,
  Bell,
  MessageSquare,
  MessageSquareReply,
  Bookmark,
  FolderOpen,
  FileEdit,
  CheckSquare,
  Calendar,
  Headphones,
  Workflow,
  Blocks,
  BarChart3,
  Shield,
  Settings,
  Search,
  Plus,
  Hash,
  Lock,
  Megaphone,
  ChevronDown,
  Menu,
  X,
  Sparkles,
  Keyboard,
  UserPlus,
  LogOut,
  User,
  HelpCircle,
} from 'lucide-react';
import { CHANNEL_TYPES, SOCKET_EVENTS } from '@olly/shared';
import { apiRequest, appUrl } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { computeEffectiveLeftRgb } from '@/lib/theme';
import { useAuthStore } from '@/stores/authStore';
import { BrandLogo } from '@/components/BrandLogo';
import { ThemeMenuButton } from '@/components/ThemeCustomizer';
import { MemberProfileModal, type ProfileMemberSummary } from '@/components/MemberProfileModal';
import { useProfileModalStore } from '@/stores/profileModalStore';
import { Avatar, Badge, Button, Input, Modal, useToast } from '@/components/ui/Primitives';

interface ChannelSummary {
  id: string;
  name: string;
  type: string;
  isPrivate: boolean;
  unreadCount: number;
}

interface DmSummary {
  id: string;
  isGroup: boolean;
  name?: string | null;
  unreadCount: number;
  members: Array<{
    user: { id: string; fullName: string; avatarUrl?: string | null; presence?: { status: string } | null };
  }>;
}

type MemberSummary = ProfileMemberSummary;

interface UserGroupSummary {
  id: string;
  name: string;
  handle: string;
  description: string;
  members: Array<{ userId: string; user: { id: string; fullName: string; email: string } }>;
}

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const isDmRoute = location.pathname.startsWith('/app/dm');
  const wasDmRouteRef = useRef(isDmRoute);
  const {
    user,
    workspaces,
    activeWorkspaceId,
    selectWorkspace,
    logout,
    theme,
    colorTheme,
    customLeftHex,
    customRightHex,
  } = useAuthStore();

  const { isDark: leftIsDark } = computeEffectiveLeftRgb(
    theme,
    colorTheme,
    customLeftHex,
    customRightHex
  );

  const [sidebarOpen, setSidebarOpen] = useState(!isDmRoute);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (isDmRoute !== wasDmRouteRef.current) {
      wasDmRouteRef.current = isDmRoute;
      setSidebarOpen(!isDmRoute);
    }
  }, [isDmRoute]);
  const [channels, setChannels] = useState<ChannelSummary[]>([]);
  const [dms, setDms] = useState<DmSummary[]>([]);
  const [members, setMembers] = useState<MemberSummary[]>([]);
  const [userGroups, setUserGroups] = useState<UserGroupSummary[]>([]);
  const [unreadNotifs, setUnreadNotifs] = useState(0);

  // Modals & Drawers
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showCreateDmModal, setShowCreateDmModal] = useState(false);
  const [showCreateWsModal, setShowCreateWsModal] = useState(false);
  const [showJoinWsModal, setShowJoinWsModal] = useState(false);
  const [showQuickSwitcher, setShowQuickSwitcher] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [activeGroupModal, setActiveGroupModal] = useState<UserGroupSummary | null>(null);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupHandle, setNewGroupHandle] = useState('');
  const [newGroupMemberIds, setNewGroupMemberIds] = useState<string[]>([]);

  // Form states
  const [chForm, setChForm] = useState({ name: '', description: '', type: 'public', isPrivate: false });
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteFullName, setInviteFullName] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [directAddMode, setDirectAddMode] = useState(true);
  const [addedTeammateInfo, setAddedTeammateInfo] = useState<{
    email: string;
    starterPassword?: string;
    inviteToken?: string;
    emailDelivered?: boolean;
    emailError?: string;
  } | null>(null);
  const [dmSelectedUsers, setDmSelectedUsers] = useState<string[]>([]);
  const [dmGroupName, setDmGroupName] = useState('');
  const [newWsName, setNewWsName] = useState('');
  const [joinTokenInput, setJoinTokenInput] = useState('');
  const [joinWsLoading, setJoinWsLoading] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [searchBar, setSearchBar] = useState('');

  // AI Drawer state
  const [aiAction, setAiAction] = useState<'ask' | 'summarize_channel' | 'extract_actions' | 'draft_reply'>('ask');
  const [aiQuery, setAiQuery] = useState('');
  const [aiResponse, setAiResponse] = useState<{ answer: string; mode: string; extractedTasks: Array<{ title: string }> } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];

  async function loadSidebarData() {
    if (!activeWorkspaceId) return;
    try {
      const [chData, dmData, memData, grpData, notifData] = await Promise.all([
        apiRequest<ChannelSummary[]>('/channels'),
        apiRequest<DmSummary[]>('/conversations'),
        apiRequest<MemberSummary[]>(`/workspaces/${activeWorkspaceId}/members`),
        apiRequest<UserGroupSummary[]>(`/workspaces/${activeWorkspaceId}/groups`),
        apiRequest<{ unreadCount: number }>('/notifications'),
      ]);
      setChannels(chData);
      setDms(dmData);
      setMembers(memData);
      setUserGroups(grpData);
      setUnreadNotifs(notifData.unreadCount);
    } catch {
      // handled gracefully
    }
  }

  useEffect(() => {
    void loadSidebarData();
  }, [activeWorkspaceId]);

  // Real-time listeners for notifications, presence, channels
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;

    const onNotif = () => {
      setUnreadNotifs((c) => c + 1);
    };
    const onRefresh = () => {
      void loadSidebarData();
    };

    sock.on(SOCKET_EVENTS.NOTIFICATION_NEW, onNotif);
    sock.on(SOCKET_EVENTS.USER_ONLINE, onRefresh);
    sock.on(SOCKET_EVENTS.USER_OFFLINE, onRefresh);
    sock.on(SOCKET_EVENTS.PRESENCE_UPDATE, onRefresh);
    sock.on('channel:created', onRefresh);
    return () => {
      sock.off(SOCKET_EVENTS.NOTIFICATION_NEW, onNotif);
      sock.off(SOCKET_EVENTS.USER_ONLINE, onRefresh);
      sock.off(SOCKET_EVENTS.USER_OFFLINE, onRefresh);
      sock.off(SOCKET_EVENTS.PRESENCE_UPDATE, onRefresh);
      sock.off('channel:created', onRefresh);
    };
  }, [activeWorkspaceId]);

  // Global keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const inInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowQuickSwitcher((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        navigate('/app/activity');
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setSidebarOpen(false);
        setMobileMenuOpen(false);
        navigate('/app/dm');
      } else if (e.key === 'Escape') {
        setShowQuickSwitcher(false);
        setShowShortcuts(false);
      } else if (e.key === '?' && !inInput) {
        setShowShortcuts((v) => !v);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  async function handleCreateChannel(e: React.FormEvent) {
    e.preventDefault();
    try {
      const ch = await apiRequest<ChannelSummary>('/channels', {
        method: 'POST',
        body: JSON.stringify(chForm),
      });
      setShowCreateChannel(false);
      setChForm({ name: '', description: '', type: 'public', isPrivate: false });
      await loadSidebarData();
      toast(`Created #${ch.name}`, 'success');
      navigate(`/app/channels/${ch.id}`);
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Failed to create channel', 'error');
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspaceId) return;
    try {
      if (directAddMode) {
        const res = await apiRequest<{
          member: MemberSummary;
          isNewAccount: boolean;
          starterPassword?: string;
          emailResult?: { delivered?: boolean; error?: string };
        }>(`/workspaces/${activeWorkspaceId}/members/direct-add`, {
          method: 'POST',
          body: JSON.stringify({
            email: inviteEmail,
            fullName: inviteFullName || undefined,
            roleName: inviteRole,
          }),
        });
        setAddedTeammateInfo({
          email: res.member.user.email,
          starterPassword: res.starterPassword,
          emailDelivered: Boolean(res.emailResult?.delivered),
          emailError: res.emailResult?.error,
        });
        setInviteEmail('');
        setInviteFullName('');
        await loadSidebarData();
        toast(
          res.emailResult?.delivered
            ? `${res.member.user.fullName} added and confirmation email sent!`
            : `${res.member.user.fullName} added! Share the login details shown below.`,
          'success'
        );
      } else {
        const res = await apiRequest<{
          invitation: { token: string };
          emailResult?: { delivered?: boolean; error?: string };
        }>(`/workspaces/${activeWorkspaceId}/invitations`, {
          method: 'POST',
          body: JSON.stringify({ email: inviteEmail, roleName: inviteRole }),
        });
        setAddedTeammateInfo({
          email: inviteEmail,
          inviteToken: res.invitation.token,
          emailDelivered: Boolean(res.emailResult?.delivered),
          emailError: res.emailResult?.error,
        });
        setInviteEmail('');
        setInviteFullName('');
        toast(
          res.emailResult?.delivered
            ? 'Invitation email sent!'
            : 'Invitation link created! Share the link shown below.',
          'success'
        );
      }
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Failed to add teammate', 'error');
    }
  }

  async function handleStartDm(e: React.FormEvent) {
    e.preventDefault();
    if (dmSelectedUsers.length === 0) return;
    try {
      const conv = await apiRequest<DmSummary>('/conversations', {
        method: 'POST',
        body: JSON.stringify({
          participantIds: dmSelectedUsers,
          isGroup: dmSelectedUsers.length > 1,
          name: dmGroupName || undefined,
        }),
      });
      setShowCreateDmModal(false);
      setDmSelectedUsers([]);
      setDmGroupName('');
      await loadSidebarData();
      navigate(`/app/dm/${conv.id}`);
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Failed to create DM', 'error');
    }
  }

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ workspace: { id: string; name: string; slug: string } }>(
        '/workspaces',
        { method: 'POST', workspaceId: null, body: JSON.stringify({ name: newWsName }) }
      );
      setShowCreateWsModal(false);
      setNewWsName('');
      await useAuthStore.getState().loadMe();
      selectWorkspace(res.workspace.id);
      toast(`Switched to ${res.workspace.name}`, 'success');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Failed to create workspace', 'error');
    }
  }

  async function handleJoinWorkspaceByToken(e: React.FormEvent) {
    e.preventDefault();
    const token = joinTokenInput.trim();
    if (!token) return;
    setJoinWsLoading(true);
    try {
      const res = await apiRequest<{ workspaceId: string; joined: boolean }>(
        '/workspaces/invitations/accept',
        {
          method: 'POST',
          workspaceId: null,
          body: JSON.stringify({ token }),
        }
      );
      setShowJoinWsModal(false);
      setJoinTokenInput('');
      await useAuthStore.getState().loadMe();
      if (res.workspaceId) selectWorkspace(res.workspaceId);
      toast('Joined workspace!', 'success');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Invalid or expired invite token', 'error');
    } finally {
      setJoinWsLoading(false);
    }
  }

  async function runAiAssist(e: React.FormEvent) {
    e.preventDefault();
    setAiLoading(true);
    try {
      const res = await apiRequest<{
        answer: string;
        mode: string;
        extractedTasks: Array<{ title: string }>;
      }>('/ai/assist', {
        method: 'POST',
        body: JSON.stringify({
          action: aiAction,
          query: aiQuery,
          channelId: channels[0]?.id,
        }),
      });
      setAiResponse(res);
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'AI request failed', 'error');
    } finally {
      setAiLoading(false);
    }
  }

  async function updatePresence(status: 'active' | 'away' | 'dnd' | 'offline') {
    await apiRequest('/users/me/presence', {
      method: 'PUT',
      workspaceId: null,
      body: JSON.stringify({ status }),
    });
    toast(`Status updated to ${status}`, 'info');
    await useAuthStore.getState().loadMe();
  }

  const navItems = [
    { to: '/app', label: 'Home', icon: <Home className="h-4 w-4" />, end: true },
    { to: '/app/activity', label: 'Activity', icon: <Bell className="h-4 w-4" />, badge: unreadNotifs },
    { to: '/app/threads', label: 'Threads', icon: <MessageSquareReply className="h-4 w-4" /> },
    { to: '/app/dm', label: 'Direct Messages', icon: <MessageSquare className="h-4 w-4" /> },
    { to: '/app/files', label: 'Files', icon: <FolderOpen className="h-4 w-4" /> },
    { to: '/app/canvases', label: 'Canvases', icon: <FileEdit className="h-4 w-4" /> },
    { to: '/app/tasks', label: 'Tasks & Projects', icon: <CheckSquare className="h-4 w-4" /> },
    { to: '/app/calendar', label: 'Calendar', icon: <Calendar className="h-4 w-4" /> },
    { to: '/app/huddles', label: 'Huddles & Meetings', icon: <Headphones className="h-4 w-4" /> },
    { to: '/app/workflows', label: 'Workflows', icon: <Workflow className="h-4 w-4" /> },
    { to: '/app/integrations', label: 'Apps & Integrations', icon: <Blocks className="h-4 w-4" /> },
    { to: '/app/analytics', label: 'Analytics', icon: <BarChart3 className="h-4 w-4" /> },
  ];

  const isAdminOrOwner = activeWorkspace?.role === 'owner' || activeWorkspace?.role === 'admin';

  const sidebarContent = (
    <div
      className="flex flex-col h-full w-64 select-none transition-colors duration-300 border-r"
      style={{
        backgroundColor: 'rgb(var(--olly-left-bg))',
        color: 'rgb(var(--olly-left-text))',
        borderColor: 'rgb(var(--olly-left-border))',
      }}
    >
      {/* Workspace Switcher */}
      <div
        className="p-3 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'rgb(var(--olly-left-border))' }}
      >
        <div className="relative flex-1 min-w-0">
          <select
            aria-label="Switch workspace"
            value={activeWorkspaceId || ''}
            onChange={(e) => {
              if (e.target.value === '__create__') {
                setShowCreateWsModal(true);
              } else if (e.target.value === '__join__') {
                setShowJoinWsModal(true);
              } else {
                selectWorkspace(e.target.value);
              }
            }}
            style={{
              backgroundColor: 'rgb(var(--olly-left-surface))',
              borderColor: 'rgb(var(--olly-left-border))',
              color: 'rgb(var(--olly-left-text))',
            }}
            className="w-full appearance-none border rounded-lg px-3 py-2 pr-7 text-sm font-semibold truncate cursor-pointer outline-none hover:opacity-95 transition"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">
                {ws.name}
              </option>
            ))}
            <option value="__create__" className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">+ Create new workspace</option>
            <option value="__join__" className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">+ Join with invite token</option>
          </select>
          <ChevronDown
            className="h-4 w-4 pointer-events-none absolute right-2 top-2.5"
            style={{ color: 'rgb(var(--olly-left-muted))' }}
          />
        </div>
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="md:hidden p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:bg-[rgb(var(--olly-left-surface))]"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Nav */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        <nav className="space-y-0.5" aria-label="Workspace navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => {
                setMobileMenuOpen(false);
                if (item.to === '/app/dm') {
                  setSidebarOpen(false);
                }
              }}
              className={({ isActive }) =>
                `flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  isActive
                    ? 'bg-brand-600 text-white shadow-xs'
                    : 'text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]'
                }`
              }
            >
              <span className="flex items-center gap-2.5">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.badge ? (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                  {item.badge}
                </span>
              ) : null}
            </NavLink>
          ))}
          {isAdminOrOwner && (
            <NavLink
              to="/admin"
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  isActive
                    ? 'bg-brand-600 text-white shadow-xs'
                    : 'text-amber-700 dark:text-amber-300 hover:bg-[rgb(var(--olly-left-surface))]'
                }`
              }
            >
              <Shield className="h-4 w-4" />
              <span>Admin Console</span>
            </NavLink>
          )}
        </nav>

        {/* Channels */}
        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[rgb(var(--olly-left-muted))]">
              Channels
            </span>
            <button
              onClick={() => setShowCreateChannel(true)}
              title="Add channel"
              aria-label="Add channel"
              className="p-1 rounded hover:bg-[rgb(var(--olly-left-surface))] text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {channels.map((ch) => (
              <NavLink
                key={ch.id}
                to={`/app/channels/${ch.id}`}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
                    isActive
                      ? 'bg-brand-600 text-white font-semibold shadow-xs'
                      : 'text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]'
                  }`
                }
              >
                <span className="flex items-center gap-2 truncate">
                  {ch.isPrivate ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  ) : ch.type === 'announcement' ? (
                    <Megaphone className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  ) : (
                    <Hash className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  )}
                  <span className="truncate">{ch.name}</span>
                </span>
                {ch.unreadCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-brand-500 text-white text-[10px] font-bold">
                    {ch.unreadCount}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        </div>

        {/* Direct Messages */}
        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[rgb(var(--olly-left-muted))]">
              Direct Messages
            </span>
            <button
              onClick={() => setShowCreateDmModal(true)}
              title="New direct message"
              aria-label="New direct message"
              className="p-1 rounded hover:bg-[rgb(var(--olly-left-surface))] text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {dms.map((dm) => {
              const others = dm.members.filter((m) => m.user.id !== user?.id);
              const label =
                dm.name ||
                others.map((o) => o.user.fullName).join(', ') ||
                'Saved Notes';
              const status = !dm.isGroup ? others[0]?.user.presence?.status || 'offline' : undefined;

              return (
                <NavLink
                  key={dm.id}
                  to={`/app/dm/${dm.id}`}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setSidebarOpen(false);
                  }}
                  className={({ isActive }) =>
                    `flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
                      isActive
                        ? 'bg-brand-600 text-white font-semibold shadow-xs'
                        : 'text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]'
                    }`
                  }
                >
                  <span className="flex items-center gap-2 truncate">
                    <Avatar name={label} size="xs" presence={status} />
                    <span className="truncate">{label}</span>
                  </span>
                  {dm.unreadCount > 0 && (
                    <span className="px-1.5 rounded-full bg-brand-500 text-white text-[10px] font-bold">
                      {dm.unreadCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
          <button
            onClick={() => {
              setAddedTeammateInfo(null);
              setShowInviteModal(true);
            }}
            className="mt-3 w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-brand-700 dark:text-brand-300 hover:bg-[rgb(var(--olly-left-surface))] transition"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Add teammates</span>
          </button>
        </div>

        {/* User Groups (@mentions) */}
        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[rgb(var(--olly-left-muted))]">
              User Groups (@)
            </span>
            {isAdminOrOwner && (
              <button
                type="button"
                onClick={() => {
                  setNewGroupName('');
                  setNewGroupHandle('');
                  setNewGroupMemberIds(user?.id ? [user.id] : []);
                  setShowCreateGroupModal(true);
                }}
                title="Create user group"
                aria-label="Create user group"
                className="p-1 rounded hover:bg-[rgb(var(--olly-left-surface))] text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {userGroups.length === 0 ? (
            <p className="px-2.5 text-[11px] text-[rgb(var(--olly-left-muted))]">
              No @mention groups yet
            </p>
          ) : (
            <div className="space-y-0.5">
              {userGroups.map((g) => (
                <button
                  key={g.id}
                  onClick={() => setActiveGroupModal(g)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))] transition text-left"
                >
                  <span className="truncate font-medium">@{g.handle}</span>
                  <span className="text-[10px] text-[rgb(var(--olly-left-muted))]">{g.members.length}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom User & Quick Settings */}
      <div
        className="p-3 border-t flex items-center justify-between gap-2"
        style={{ borderColor: 'rgb(var(--olly-left-border))' }}
      >
        <Link to="/app/profile" className="flex items-center gap-2 min-w-0">
          <Avatar
            name={user?.fullName || 'User'}
            src={user?.avatarUrl}
            size="sm"
            presence={user?.presence?.status || 'active'}
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold truncate text-[rgb(var(--olly-left-text))]">{user?.fullName}</div>
            <div className="text-[10px] truncate text-[rgb(var(--olly-left-muted))]">
              {user?.statuses?.[0]?.text || user?.presence?.status || 'Active'}
            </div>
          </div>
        </Link>
        <div className="flex items-center gap-1">
          <Link to="/app/settings" title="Settings" className="p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]">
            <Settings className="h-4 w-4" />
          </Link>
          <button
            onClick={() => {
              void logout();
              navigate('/login');
            }}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:text-rose-500 hover:bg-[rgb(var(--olly-left-surface))]"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden">
      {/* Top Global Bar */}
      <header
        className="h-12 shrink-0 border-b px-3 flex items-center justify-between gap-3 transition-colors duration-300"
        style={{
          backgroundColor: 'rgb(var(--olly-chrome-bg))',
          borderColor: 'rgb(var(--olly-chrome-border))',
          color: 'rgb(var(--olly-left-text))',
        }}
      >
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              if (window.innerWidth < 768) setMobileMenuOpen(true);
              else setSidebarOpen((v) => !v);
            }}
            aria-label="Toggle navigation sidebar"
            className="p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]"
          >
            <Menu className="h-4 w-4" />
          </button>
          <Link to="/app" className="hidden sm:inline-flex items-center gap-2">
            <BrandLogo size="sm" lightText={leftIsDark} />
            {activeWorkspace && (
              <span
                style={{
                  backgroundColor: 'rgb(var(--olly-left-surface))',
                  borderColor: 'rgb(var(--olly-left-border))',
                  color: 'rgb(var(--olly-left-text))',
                }}
                className="px-2 py-0.5 rounded text-[11px] font-medium border"
              >
                {activeWorkspace.name}
              </span>
            )}
          </Link>
        </div>

        {/* Global Search */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate(`/app/search?q=${encodeURIComponent(searchBar)}`);
          }}
          className="flex-1 max-w-xl"
        >
          <div className="relative">
            <Search
              className="h-3.5 w-3.5 absolute left-3 top-2.5"
              style={{ color: 'rgb(var(--olly-left-muted))' }}
            />
            <input
              value={searchBar}
              onChange={(e) => setSearchBar(e.target.value)}
              placeholder={`Search ${activeWorkspace?.name || 'OllySpace'} (Ctrl+K quick switch)`}
              style={{
                backgroundColor: 'rgb(var(--olly-left-surface))',
                borderColor: 'rgb(var(--olly-left-border))',
                color: 'rgb(var(--olly-left-text))',
              }}
              className="w-full h-8 pl-8 pr-16 rounded-lg border text-xs placeholder:text-[rgb(var(--olly-left-muted))] focus:border-brand-500 outline-none"
            />
            <button
              type="button"
              onClick={() => setShowQuickSwitcher(true)}
              style={{
                backgroundColor: 'rgb(var(--olly-left-bg))',
                color: 'rgb(var(--olly-left-muted))',
                borderColor: 'rgb(var(--olly-left-border))',
              }}
              className="absolute right-2 top-1.5 px-1.5 py-0.5 rounded border text-[10px]"
            >
              ⌘K
            </button>
          </div>
        </form>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Availability status"
            value={user?.presence?.status || 'active'}
            onChange={(e) => void updatePresence(e.target.value as 'active' | 'away' | 'dnd' | 'offline')}
            style={{
              backgroundColor: 'rgb(var(--olly-left-surface))',
              borderColor: 'rgb(var(--olly-left-border))',
              color: 'rgb(var(--olly-left-text))',
            }}
            className="hidden sm:block h-7 px-2 rounded-lg border text-[11px] outline-none"
          >
            <option value="active" className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">🟢 Active</option>
            <option value="away" className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">🟡 Away</option>
            <option value="dnd" className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">🔴 Do Not Disturb</option>
            <option value="offline" className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">⚪ Offline</option>
          </select>

          <button
            onClick={() => setShowAiDrawer(true)}
            title="OllySpace AI Assistant"
            className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-medium transition"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">AI</span>
          </button>

          <Link
            to="/app/activity"
            title="Notifications"
            className="relative p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]"
          >
            <Bell className="h-4 w-4" />
            {unreadNotifs > 0 && (
              <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                {unreadNotifs}
              </span>
            )}
          </Link>

          <ThemeMenuButton variant="chrome" />

          <Link
            to="/app/help"
            title="Help & Team Guide"
            aria-label="Help and team guide"
            className="p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]"
          >
            <HelpCircle className="h-4 w-4" />
          </Link>

          <button
            onClick={() => setShowShortcuts(true)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="hidden sm:inline-flex p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]"
          >
            <Keyboard className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Body */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Desktop Sidebar */}
        {sidebarOpen && <aside className="hidden md:block shrink-0">{sidebarContent}</aside>}

        {/* Mobile Drawer Sidebar */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div className="relative z-10">{sidebarContent}</div>
            <div className="flex-1 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          </div>
        )}

        {/* Active View */}
        <main
          className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden pb-14 md:pb-0 transition-colors duration-300"
          style={{
            backgroundColor: 'rgb(var(--olly-right-bg))',
            color: 'rgb(var(--olly-right-text))',
          }}
        >
          <Outlet
            context={{
              channels,
              dms,
              members,
              userGroups,
              refreshSidebar: loadSidebarData,
              openWorkspaceSidebar: () => setSidebarOpen(true),
              closeWorkspaceSidebar: () => setSidebarOpen(false),
              openCreateDmModal: () => setShowCreateDmModal(true),
              openInviteModal: () => {
                setAddedTeammateInfo(null);
                setShowInviteModal(true);
              },
            }}
          />
        </main>
      </div>

      {/* Dedicated Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 h-14 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 z-30"
      >
        {[
          { to: '/app', label: 'Home', icon: <Home className="h-4 w-4" />, end: true },
          { to: '/app/dm', label: 'DMs', icon: <MessageSquare className="h-4 w-4" /> },
          { to: '/app/activity', label: 'Activity', icon: <Bell className="h-4 w-4" /> },
          { to: '/app/search', label: 'Search', icon: <Search className="h-4 w-4" /> },
          { to: '/app/profile', label: 'You', icon: <User className="h-4 w-4" /> },
        ].map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            onClick={() => {
              if (tab.to === '/app/dm') {
                setSidebarOpen(false);
                setMobileMenuOpen(false);
              }
            }}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-500'
              }`
            }
          >
            {tab.icon}
            <span>{tab.label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Modals */}
      <Modal
        open={showCreateChannel}
        onClose={() => {
          setShowCreateChannel(false);
          setChForm({ name: '', description: '', type: 'public', isPrivate: false });
        }}
        title="Create a channel"
      >
        <form onSubmit={handleCreateChannel} className="space-y-4">
          <Input
            label="Channel name"
            required
            value={chForm.name}
            onChange={(e) => setChForm({ ...chForm, name: e.target.value })}
            placeholder="e.g. product-launches"
          />
          <Input
            label="Description"
            value={chForm.description}
            onChange={(e) => setChForm({ ...chForm, description: e.target.value })}
            placeholder="What is this channel about?"
          />
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Channel type</label>
            <select
              value={chForm.type}
              onChange={(e) => {
                const nextType = e.target.value;
                setChForm({
                  ...chForm,
                  type: nextType,
                  isPrivate: nextType === 'private' ? true : nextType === 'public' ? false : chForm.isPrivate,
                });
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              {CHANNEL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
          </div>
          {chForm.type === 'public' ? (
            <p className="text-xs text-emerald-600 dark:text-emerald-400">
              Public channel — visible to everyone in {activeWorkspace?.name || 'this workspace'}.
            </p>
          ) : chForm.type === 'private' ? (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Private channel — only invited members can view or join.
            </p>
          ) : (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={chForm.isPrivate}
                onChange={(e) => setChForm({ ...chForm, isPrivate: e.target.checked })}
              />
              Make private (invite-only)
            </label>
          )}
          <Button type="submit" className="w-full">Create channel</Button>
        </form>
      </Modal>

      <Modal open={showInviteModal} onClose={() => setShowInviteModal(false)} title="Add teammates to workspace">
        <form onSubmit={handleInvite} className="space-y-4">
          <Input
            label="Email address (personal Gmail or work email)"
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@gmail.com or name@company.com"
          />
          {directAddMode && (
            <Input
              label="Full name"
              value={inviteFullName}
              onChange={(e) => setInviteFullName(e.target.value)}
              placeholder="e.g. Jordan Taylor"
            />
          )}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium">Role</label>
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="member">Member (recommended for team)</option>
              <option value="admin">Admin</option>
              <option value="guest">Guest</option>
            </select>
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={directAddMode}
              onChange={(e) => setDirectAddMode(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Add directly to workspace right away (immediately adds them to channels &amp; DMs and generates starter login if they do not have an account yet).
            </span>
          </label>
          {addedTeammateInfo && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs space-y-1.5 break-all">
              <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                Teammate added: {addedTeammateInfo.email}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                {addedTeammateInfo.emailDelivered
                  ? 'Confirmation email sent to their inbox.'
                  : addedTeammateInfo.emailError
                    ? `Email send error (${addedTeammateInfo.emailError}) — share these sign-in details:`
                    : 'SMTP email not configured on Render API yet — add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM on Render, or share these sign-in details:'}
              </div>
              <div>
                Sign-in link: <code>{appUrl('/login')}</code>
              </div>
              {addedTeammateInfo.starterPassword && (
                <div>
                  Starter password: <code>{addedTeammateInfo.starterPassword}</code>
                </div>
              )}
              {addedTeammateInfo.inviteToken && (
                <div>
                  Invite link:{' '}
                  <code>{appUrl(`/register?invite=${addedTeammateInfo.inviteToken}`)}</code>
                </div>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-1"
                onClick={() => {
                  const text = addedTeammateInfo.inviteToken
                    ? `Join our OllySpace workspace: ${appUrl(`/register?invite=${addedTeammateInfo.inviteToken}`)}`
                    : `You were added to ${activeWorkspace?.name || 'OllySpace'}. Sign in at ${appUrl('/login')} with ${addedTeammateInfo.email}${
                        addedTeammateInfo.starterPassword
                          ? ` (password: ${addedTeammateInfo.starterPassword}) or Continue with Google.`
                          : ' or Continue with Google.'
                      }`;
                  void navigator.clipboard?.writeText(text);
                  toast('Login details copied to clipboard', 'success');
                }}
              >
                Copy login details
              </Button>
            </div>
          )}
          <Button type="submit" className="w-full">
            {directAddMode ? 'Add teammate now' : 'Send invitation link'}
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(activeGroupModal)}
        onClose={() => setActiveGroupModal(null)}
        title={activeGroupModal ? `${activeGroupModal.name} (@${activeGroupModal.handle})` : 'User Group'}
      >
        {activeGroupModal && (() => {
          const liveGroup = userGroups.find((g) => g.id === activeGroupModal.id) || activeGroupModal;
          return (
            <div className="space-y-4">
              <p className="text-xs text-slate-500">
                Type <code>@{liveGroup.handle}</code> in any channel message to mention and notify all selected members at once.
              </p>

              <div className="space-y-2">
                <div className="text-xs font-semibold">
                  {isAdminOrOwner ? 'Check teammates to include in this group:' : `Members (${liveGroup.members.length})`}
                </div>
                {isAdminOrOwner ? (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {members.map((m) => {
                      const inGroup = liveGroup.members.some((gm) => gm.userId === m.userId);
                      return (
                        <label
                          key={m.userId}
                          className="flex items-center justify-between p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-brand-400 text-xs cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Avatar name={m.user.fullName} size="xs" presence={m.user.presence?.status} />
                            <span>
                              <div className="font-semibold">{m.user.fullName}</div>
                              <div className="text-[11px] text-slate-400">{m.user.email}</div>
                            </span>
                          </span>
                          <input
                            type="checkbox"
                            checked={inGroup}
                            onChange={async (e) => {
                              if (!activeWorkspaceId) return;
                              if (e.target.checked) {
                                await apiRequest(`/workspaces/${activeWorkspaceId}/groups/${liveGroup.id}/members`, {
                                  method: 'POST',
                                  body: JSON.stringify({ userId: m.userId }),
                                });
                                toast(`Added ${m.user.fullName} to @${liveGroup.handle}`, 'success');
                              } else {
                                await apiRequest(`/workspaces/${activeWorkspaceId}/groups/${liveGroup.id}/members/${m.userId}`, {
                                  method: 'DELETE',
                                });
                                toast(`Removed ${m.user.fullName} from @${liveGroup.handle}`, 'info');
                              }
                              await loadSidebarData();
                            }}
                          />
                        </label>
                      );
                    })}
                  </div>
                ) : liveGroup.members.length === 0 ? (
                  <p className="text-xs text-slate-400">No members assigned to this group yet.</p>
                ) : (
                  liveGroup.members.map((gm) => (
                    <button
                      key={gm.userId}
                      type="button"
                      onClick={() => {
                        setActiveGroupModal(null);
                        useProfileModalStore.getState().openProfile(gm.userId);
                      }}
                      className="w-full flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 hover:bg-brand-50 dark:hover:bg-brand-950/30 transition cursor-pointer"
                    >
                      <span className="font-medium">{gm.user.fullName}</span>
                      <span className="text-slate-400">{gm.user.email}</span>
                    </button>
                  ))
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {liveGroup.members.filter((m) => m.userId !== user?.id).length > 0 && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      const ids = liveGroup.members
                        .map((m) => m.userId)
                        .filter((id) => id !== user?.id);
                      const conv = await apiRequest<DmSummary>('/conversations', {
                        method: 'POST',
                        body: JSON.stringify({
                          participantIds: ids,
                          isGroup: ids.length > 1,
                          name: liveGroup.name,
                        }),
                      });
                      setActiveGroupModal(null);
                      await loadSidebarData();
                      navigate(`/app/dm/${conv.id}`);
                    }}
                  >
                    Start Group Chat
                  </Button>
                )}
                {isAdminOrOwner && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setActiveGroupModal(null);
                      setAddedTeammateInfo(null);
                      setShowInviteModal(true);
                    }}
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add New Teammate
                  </Button>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal open={showCreateGroupModal} onClose={() => setShowCreateGroupModal(false)} title="Create User Group (@mention)">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeWorkspaceId) return;
            try {
              const created = await apiRequest<UserGroupSummary>(`/workspaces/${activeWorkspaceId}/groups`, {
                method: 'POST',
                body: JSON.stringify({
                  name: newGroupName,
                  handle: newGroupHandle || newGroupName,
                  memberIds: newGroupMemberIds,
                }),
              });
              setShowCreateGroupModal(false);
              await loadSidebarData();
              toast(`Created @${created.handle} with ${newGroupMemberIds.length} member(s)`, 'success');
            } catch (err: unknown) {
              toast((err as { message?: string }).message || 'Failed to create group', 'error');
            }
          }}
          className="space-y-4"
        >
          <Input
            label="Group name"
            required
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="e.g. Product Team"
          />
          <Input
            label="Mention handle (@)"
            required
            value={newGroupHandle}
            onChange={(e) => setNewGroupHandle(e.target.value)}
            placeholder="e.g. product"
          />
          <div className="space-y-1.5">
            <div className="text-xs font-semibold">Select teammates to add right now:</div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {members.map((m) => {
                const checked = newGroupMemberIds.includes(m.userId);
                return (
                  <label
                    key={m.userId}
                    className="flex items-center justify-between p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                  >
                    <span>
                      <strong>{m.user.fullName}</strong> ({m.user.email})
                    </span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setNewGroupMemberIds((prev) =>
                          e.target.checked ? [...prev, m.userId] : prev.filter((id) => id !== m.userId)
                        )
                      }
                    />
                  </label>
                );
              })}
            </div>
          </div>
          <Button type="submit" className="w-full">Create Group</Button>
        </form>
      </Modal>

      <Modal open={showCreateDmModal} onClose={() => setShowCreateDmModal(false)} title="Start a direct or group message">
        <form onSubmit={handleStartDm} className="space-y-4">
          {members.filter((m) => m.userId !== user?.id).length === 0 ? (
            <div className="text-center py-6 space-y-3">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No teammates in this workspace yet
              </p>
              <p className="text-xs text-slate-500">
                Add your teammates by email first, then you can start private 1-on-1 chats or group chats with them here.
              </p>
              <Button
                type="button"
                onClick={() => {
                  setShowCreateDmModal(false);
                  setAddedTeammateInfo(null);
                  setShowInviteModal(true);
                }}
              >
                <UserPlus className="h-4 w-4" /> Add Teammates Now
              </Button>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-500">
                Select <strong>1 person</strong> for a private 1-on-1 chat, or select <strong>multiple people</strong> for a group chat.
              </p>
              {dmSelectedUsers.length > 1 && (
                <Input
                  label="Group name (optional)"
                  value={dmGroupName}
                  onChange={(e) => setDmGroupName(e.target.value)}
                  placeholder="e.g. Core Team"
                />
              )}
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {members
                  .filter((m) => m.userId !== user?.id)
                  .map((m) => {
                    const checked = dmSelectedUsers.includes(m.userId);
                    return (
                      <label
                        key={m.userId}
                        className="flex items-center justify-between p-2 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:border-brand-400"
                      >
                        <span className="flex items-center gap-2.5">
                          <Avatar name={m.user.fullName} size="sm" presence={m.user.presence?.status} />
                          <span>
                            <div className="text-sm font-medium">{m.user.fullName}</div>
                            <div className="text-xs text-slate-400">{m.user.email}</div>
                          </span>
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setDmSelectedUsers((prev) =>
                              e.target.checked ? [...prev, m.userId] : prev.filter((id) => id !== m.userId)
                            )
                          }
                        />
                      </label>
                    );
                  })}
              </div>
              <Button type="submit" disabled={dmSelectedUsers.length === 0} className="w-full">
                {dmSelectedUsers.length > 1 ? 'Start group chat' : 'Start 1-on-1 chat'}
              </Button>
            </>
          )}
        </form>
      </Modal>

      <Modal open={showCreateWsModal} onClose={() => setShowCreateWsModal(false)} title="Create new workspace">
        <form onSubmit={handleCreateWorkspace} className="space-y-4">
          <Input
            label="Workspace name"
            required
            value={newWsName}
            onChange={(e) => setNewWsName(e.target.value)}
            placeholder="e.g. Design Studio"
          />
          <Button type="submit" className="w-full">Create & Switch</Button>
        </form>
      </Modal>

      <Modal open={showJoinWsModal} onClose={() => setShowJoinWsModal(false)} title="Join workspace with invite token">
        <form onSubmit={handleJoinWorkspaceByToken} className="space-y-4">
          <p className="text-xs text-slate-500">
            Paste the Invite Token from your invitation email to join that team workspace immediately.
          </p>
          <Input
            label="Invite token"
            required
            value={joinTokenInput}
            onChange={(e) => setJoinTokenInput(e.target.value)}
            placeholder="Paste invite token from email"
          />
          <Button type="submit" loading={joinWsLoading} className="w-full">
            Join Workspace
          </Button>
        </form>
      </Modal>

      <Modal open={showQuickSwitcher} onClose={() => setShowQuickSwitcher(false)} title="Quick Switcher (Ctrl/Cmd + K)">
        <div className="space-y-3">
          <Input
            autoFocus
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder="Jump to channel, teammate, or page..."
          />
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {channels
              .filter((c) => c.name.toLowerCase().includes(quickQuery.toLowerCase()))
              .map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    navigate(`/app/channels/${c.id}`);
                    setShowQuickSwitcher(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-sm flex items-center gap-2"
                >
                  <Hash className="h-4 w-4 text-slate-400" /> #{c.name}
                </button>
              ))}
            {members
              .filter((m) => m.user.fullName.toLowerCase().includes(quickQuery.toLowerCase()))
              .map((m) => (
                <button
                  key={m.id}
                  onClick={async () => {
                    const conv = await apiRequest<{ id: string }>('/conversations', {
                      method: 'POST',
                      body: JSON.stringify({ participantIds: [m.userId] }),
                    });
                    navigate(`/app/dm/${conv.id}`);
                    setShowQuickSwitcher(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-sm flex items-center gap-2"
                >
                  <Avatar name={m.user.fullName} size="xs" /> {m.user.fullName}
                </button>
              ))}
          </div>
        </div>
      </Modal>

      <Modal open={showShortcuts} onClose={() => setShowShortcuts(false)} title="Keyboard Shortcuts">
        <div className="space-y-2 text-sm">
          {[
            ['Ctrl / Cmd + K', 'Open Quick Switcher'],
            ['Ctrl / Cmd + Shift + A', 'Open Activity & Notifications'],
            ['Ctrl / Cmd + Shift + M', 'Open Direct Messages'],
            ['Enter', 'Send message in composer'],
            ['Shift + Enter', 'Insert new line'],
            ['Up Arrow (empty composer)', 'Edit last sent message'],
            ['Escape', 'Close modals'],
            ['?', 'Toggle this shortcuts panel'],
          ].map(([k, desc]) => (
            <div key={k} className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">{desc}</span>
              <kbd className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">{k}</kbd>
            </div>
          ))}
        </div>
      </Modal>

      <Modal open={showAiDrawer} onClose={() => setShowAiDrawer(false)} title="OllySpace AI Assistant" maxWidth="max-w-xl">
        <form onSubmit={runAiAssist} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              ['ask', 'Ask Workspace'],
              ['summarize_channel', 'Summarize Channel'],
              ['extract_actions', 'Extract Tasks'],
              ['draft_reply', 'Draft Reply'],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setAiAction(val as typeof aiAction)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  aiAction === val
                    ? 'bg-brand-600 text-white border-brand-600'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Input
            value={aiQuery}
            onChange={(e) => setAiQuery(e.target.value)}
            placeholder="Ask a question or provide context..."
          />
          <Button type="submit" loading={aiLoading} className="w-full">
            <Sparkles className="h-4 w-4" /> Run OllySpace AI
          </Button>
          {aiResponse && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between">
                <Badge variant="brand">AI-Generated ({aiResponse.mode})</Badge>
              </div>
              <p className="text-sm whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                {aiResponse.answer}
              </p>
              {aiResponse.extractedTasks.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="text-xs font-semibold">Suggested Action Items (click to create task):</div>
                  {aiResponse.extractedTasks.map((t, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={async () => {
                        await apiRequest('/tasks', {
                          method: 'POST',
                          body: JSON.stringify({ title: t.title, priority: 'medium' }),
                        });
                        toast(`Created task: ${t.title}`, 'success');
                      }}
                      className="block w-full text-left text-xs px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-brand-500"
                    >
                      + {t.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>
      </Modal>

      <MemberProfileModal
        members={members}
        userGroups={userGroups}
        refreshSidebar={loadSidebarData}
      />
    </div>
  );
}
