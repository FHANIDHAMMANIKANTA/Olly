import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import {
  Hash,
  MessageSquare,
  Headphones,
  CheckSquare,
  FolderOpen,
  Sparkles,
  Pin,
  ArrowRight,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { Badge, Button, Card, Input, Skeleton, useToast } from '@/components/ui/Primitives';
import type { MessageItem } from '@/components/MessageFeed';

interface ShellContext {
  channels: Array<{ id: string; name: string; unreadCount: number; type: string }>;
  dms: Array<{ id: string; unreadCount: number; members: Array<{ user: { fullName: string } }> }>;
  members: Array<{ userId: string }>;
  refreshSidebar: () => Promise<void>;
}

export function HomePage() {
  const { channels, dms, members, refreshSidebar } = useOutletContext<ShellContext>();
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const navigate = useNavigate();

  const [recentMessages, setRecentMessages] = useState<Array<MessageItem & { channel?: { id: string; name: string } }>>([]);
  const [tasks, setTasks] = useState<Array<{ id: string; title: string; status: string; priority: string }>>([]);
  const [meetings, setMeetings] = useState<Array<{ id: string; title: string; status: string }>>([]);
  const [files, setFiles] = useState<Array<{ id: string; originalName: string; sizeBytes: number }>>([]);
  const [inviteToken, setInviteToken] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [msgs, tks, mtgs, fls] = await Promise.all([
          apiRequest<Array<MessageItem & { channel?: { id: string; name: string } }>>('/messages?limit=12'),
          apiRequest<Array<{ id: string; title: string; status: string; priority: string }>>('/tasks?filter=mine'),
          apiRequest<Array<{ id: string; title: string; status: string }>>('/meetings'),
          apiRequest<{ files: Array<{ id: string; originalName: string; sizeBytes: number }> }>('/files'),
        ]);
        if (!active) return;
        setRecentMessages(msgs);
        setTasks(tks.slice(0, 5));
        setMeetings(mtgs.slice(0, 4));
        setFiles(fls.files.slice(0, 5));
      } catch {
        // ignore
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  async function acceptInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteToken.trim()) return;
    try {
      const res = await apiRequest<{ workspaceId: string }>('/workspaces/invitations/accept', {
        method: 'POST',
        workspaceId: null,
        body: JSON.stringify({ token: inviteToken.trim() }),
      });
      setInviteToken('');
      await useAuthStore.getState().loadMe();
      useAuthStore.getState().selectWorkspace(res.workspaceId);
      await refreshSidebar();
      toast('Joined workspace!', 'success');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Invalid invite token', 'error');
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Welcome back, {user?.fullName?.split(' ')[0]}
          </h1>
          <p className="text-sm text-slate-500">
            Here is your workspace pulse across channels, tasks, meetings, and shared files.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {channels[0] && (
            <Button size="sm" onClick={() => navigate(`/app/channels/${channels[0].id}`)}>
              <Hash className="h-4 w-4" /> Open #{channels[0].name}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => navigate('/app/huddles')}>
            <Headphones className="h-4 w-4" /> Start Huddle
          </Button>
        </div>
      </div>

      {/* Team Onboarding Checklist */}
      {(members.length < 2 || recentMessages.length === 0) && (
        <Card className="p-5 bg-gradient-to-r from-brand-50 to-purple-50 dark:from-brand-950/30 dark:to-purple-950/20 border-brand-200 dark:border-brand-800">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-semibold text-sm text-slate-900 dark:text-white">
              Startup Workspace Onboarding Checklist
            </h2>
            <Link to="/app/help" className="text-xs text-brand-600 hover:underline font-medium">
              Read Team Guide →
            </Link>
          </div>
          <div className="grid sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
              <div className="font-semibold text-emerald-600">✓ 1. Workspace Ready</div>
              <p className="text-slate-500 mt-1">Default channels #general and #random created.</p>
            </div>
            <div className="p-3 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
              <div className={`font-semibold ${members.length > 1 ? 'text-emerald-600' : 'text-brand-600'}`}>
                {members.length > 1 ? '✓' : '2.'} Add Teammates ({members.length})
              </div>
              <p className="text-slate-500 mt-1">Use &quot;Add teammates&quot; in the sidebar with personal or work emails.</p>
            </div>
            <div className="p-3 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
              <div className={`font-semibold ${dms.length > 0 ? 'text-emerald-600' : 'text-brand-600'}`}>
                {dms.length > 0 ? '✓' : '3.'} Start 1-on-1 Chats
              </div>
              <p className="text-slate-500 mt-1">Click + next to Direct Messages to open private individual chats.</p>
            </div>
            <div className="p-3 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
              <div className={`font-semibold ${recentMessages.length > 0 ? 'text-emerald-600' : 'text-brand-600'}`}>
                {recentMessages.length > 0 ? '✓' : '4.'} Post Daily Update
              </div>
              <p className="text-slate-500 mt-1">Post in #general or start a WebRTC Huddle meeting.</p>
            </div>
          </div>
        </Card>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Hash className="h-3.5 w-3.5 text-brand-500" /> Channels
          </div>
          <div className="mt-1 text-2xl font-bold">{channels.length}</div>
          <div className="text-xs text-slate-400">
            {channels.filter((c) => c.unreadCount > 0).length} unread
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5 text-emerald-500" /> Direct Messages
          </div>
          <div className="mt-1 text-2xl font-bold">{dms.length}</div>
          <div className="text-xs text-slate-400">
            {dms.filter((d) => d.unreadCount > 0).length} unread
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <CheckSquare className="h-3.5 w-3.5 text-amber-500" /> My Tasks
          </div>
          <div className="mt-1 text-2xl font-bold">{tasks.length}</div>
          <Link to="/app/tasks" className="text-xs text-brand-600 hover:underline">
            View board →
          </Link>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <FolderOpen className="h-3.5 w-3.5 text-purple-500" /> Recent Files
          </div>
          <div className="mt-1 text-2xl font-bold">{files.length}</div>
          <Link to="/app/files" className="text-xs text-brand-600 hover:underline">
            Browse files →
          </Link>
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Recent Messages */}
        <Card className="lg:col-span-2 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-brand-500" /> Recent Workspace Activity
            </h2>
            <Link to="/app/search" className="text-xs text-brand-600 hover:underline">
              Search all
            </Link>
          </div>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : recentMessages.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No recent channel messages yet.</p>
          ) : (
            <div className="space-y-3">
              {recentMessages.map((m) => (
                <Link
                  key={m.id}
                  to={m.channel ? `/app/channels/${m.channel.id}` : '/app'}
                  className="block p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-brand-300 dark:hover:border-brand-700 transition"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {m.sender.fullName}
                      {m.channel && (
                        <span className="ml-2 text-brand-600 font-normal">in #{m.channel.name}</span>
                      )}
                    </span>
                    <span className="text-slate-400">
                      {new Date(m.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 line-clamp-2">{m.content}</p>
                  {m.isPinned && (
                    <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-amber-600">
                      <Pin className="h-3 w-3" /> Pinned
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}
        </Card>

        {/* Right Column: Tasks, Meetings, Join Invite */}
        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-sm">Upcoming Tasks</h2>
              <Link to="/app/tasks" className="text-xs text-brand-600 hover:underline flex items-center gap-1">
                All <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            {tasks.length === 0 ? (
              <p className="text-xs text-slate-500">No tasks assigned yet.</p>
            ) : (
              <ul className="space-y-2">
                {tasks.map((t) => (
                  <li key={t.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium">{t.title}</span>
                    <Badge variant={t.status === 'completed' ? 'success' : 'brand'}>{t.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-sm">Huddles & Meetings</h2>
              <Link to="/app/huddles" className="text-xs text-brand-600 hover:underline">Open</Link>
            </div>
            {meetings.length === 0 ? (
              <p className="text-xs text-slate-500">No active or scheduled meetings.</p>
            ) : (
              <ul className="space-y-2">
                {meetings.map((mt) => (
                  <li key={mt.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between text-xs">
                    <span className="font-medium truncate">{mt.title}</span>
                    <Badge variant={mt.status === 'live' ? 'success' : 'neutral'}>{mt.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold text-sm flex items-center gap-1.5 mb-2">
              <UserPlus className="h-4 w-4 text-brand-500" /> Join another workspace
            </h2>
            <form onSubmit={acceptInvite} className="flex gap-2">
              <Input
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="Paste invite token"
              />
              <Button type="submit" size="sm">Join</Button>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}
