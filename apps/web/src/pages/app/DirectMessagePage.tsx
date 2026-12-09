import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  BellOff,
  Headphones,
  LogOut,
  MessageSquare,
  PanelLeft,
  Plus,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { SOCKET_EVENTS } from '@olly/shared';
import { apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/stores/authStore';
import { useProfileModalStore } from '@/stores/profileModalStore';
import { MessageComposer } from '@/components/MessageComposer';
import { MessageFeed, type MessageItem } from '@/components/MessageFeed';
import { Avatar, Badge, Button, EmptyState, Skeleton, useToast } from '@/components/ui/Primitives';

interface DmListItem {
  id: string;
  isGroup: boolean;
  name?: string | null;
  unreadCount?: number;
  selfMember?: { isMuted: boolean; isArchived: boolean };
  members: Array<{
    user: { id: string; fullName: string; avatarUrl?: string | null; presence?: { status: string } | null };
  }>;
}

interface WorkspaceMemberItem {
  id: string;
  userId: string;
  role: { name: string };
  user: {
    id: string;
    fullName: string;
    email: string;
    avatarUrl?: string | null;
    jobTitle?: string | null;
    presence?: { status: string } | null;
  };
}

export function DirectMessagePage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const currentUser = useAuthStore((s) => s.user);
  const {
    dms = [],
    members = [],
    refreshSidebar,
    openWorkspaceSidebar,
    openCreateDmModal,
    openInviteModal,
  } = useOutletContext<{
    dms: DmListItem[];
    members?: WorkspaceMemberItem[];
    refreshSidebar: () => Promise<void>;
    openWorkspaceSidebar?: () => void;
    openCreateDmModal?: () => void;
    openInviteModal?: () => void;
  }>();

  const resolvedId = conversationId || dms[0]?.id;
  const activeDm = dms.find((d) => d.id === resolvedId);

  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [threadRoot, setThreadRoot] = useState<MessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<MessageItem[]>([]);
  const [dmSearch, setDmSearch] = useState('');
  const [startingDmUserId, setStartingDmUserId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadMessages = useCallback(async () => {
    if (!resolvedId) {
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest<MessageItem[]>(`/conversations/${resolvedId}/messages`);
      setMessages(data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [resolvedId]);

  useEffect(() => {
    setLoading(true);
    setThreadRoot(null);
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    const sock = getSocket();
    if (!sock || !resolvedId) return;

    sock.emit(SOCKET_EVENTS.ROOM_JOIN, { type: 'conversation', id: resolvedId });
    const onNew = (msg: MessageItem) => {
      if (msg.conversationId !== resolvedId) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    };
    const onTypingStart = (p: { userId: string; fullName: string; conversationId?: string }) => {
      if (p.conversationId === resolvedId) {
        setTypingUsers((prev) => ({ ...prev, [p.userId]: p.fullName }));
      }
    };
    const onTypingStop = (p: { userId: string; conversationId?: string }) => {
      if (p.conversationId === resolvedId) {
        setTypingUsers((prev) => {
          const next = { ...prev };
          delete next[p.userId];
          return next;
        });
      }
    };

    sock.on(SOCKET_EVENTS.MESSAGE_NEW, onNew);
    sock.on(SOCKET_EVENTS.TYPING_START, onTypingStart);
    sock.on(SOCKET_EVENTS.TYPING_STOP, onTypingStop);

    return () => {
      sock.emit(SOCKET_EVENTS.ROOM_LEAVE, { type: 'conversation', id: resolvedId });
      sock.off(SOCKET_EVENTS.MESSAGE_NEW, onNew);
      sock.off(SOCKET_EVENTS.TYPING_START, onTypingStart);
      sock.off(SOCKET_EVENTS.TYPING_STOP, onTypingStop);
    };
  }, [resolvedId]);

  const query = dmSearch.trim().toLowerCase();

  const filteredDms = useMemo(() => {
    return dms.filter((dm) => {
      if (!query) return true;
      const others = dm.members.filter((m) => m.user.id !== currentUser?.id);
      const label = (dm.name || others.map((o) => o.user.fullName).join(', ') || 'Saved Notes').toLowerCase();
      return label.includes(query);
    });
  }, [dms, query, currentUser?.id]);

  const otherMembers = useMemo(() => {
    return members.filter((m) => {
      if (m.userId === currentUser?.id) return false;
      if (!query) return true;
      return (
        m.user.fullName.toLowerCase().includes(query) ||
        m.user.email.toLowerCase().includes(query)
      );
    });
  }, [members, query, currentUser?.id]);

  async function startDirectWithUser(userId: string) {
    setStartingDmUserId(userId);
    try {
      const conv = await apiRequest<{ id: string }>('/conversations', {
        method: 'POST',
        body: JSON.stringify({ isGroup: false, participantIds: [userId] }),
      });
      await refreshSidebar();
      navigate(`/app/dm/${conv.id}`);
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Unable to open direct message', 'error');
    } finally {
      setStartingDmUserId(null);
    }
  }

  const others = activeDm ? activeDm.members.filter((m) => m.user.id !== currentUser?.id) : [];
  const title = activeDm
    ? activeDm.name || others.map((o) => o.user.fullName).join(', ') || 'Personal Notes'
    : 'Direct Messages';

  async function startHuddle() {
    if (!resolvedId || !activeDm) return;
    const meeting = await apiRequest<{ id: string }>('/meetings', {
      method: 'POST',
      body: JSON.stringify({
        title: `Call with ${title}`,
        conversationId: resolvedId,
        isHuddle: true,
        inviteeIds: others.map((o) => o.user.id),
      }),
    });
    navigate(`/app/huddles?join=${meeting.id}`);
  }

  const totalUnread = dms.reduce((acc, d) => acc + (d.unreadCount || 0), 0);

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-transparent">
      {/* Dedicated Direct Messages Left Panel */}
      <aside
        aria-label="Direct messages panel"
        className={`${
          conversationId ? 'hidden md:flex' : 'flex'
        } w-full md:w-72 lg:w-80 shrink-0 flex-col border-r select-none transition-colors duration-300`}
        style={{
          backgroundColor: 'rgb(var(--olly-left-bg))',
          color: 'rgb(var(--olly-left-text))',
          borderColor: 'rgb(var(--olly-left-border))',
        }}
      >
        {/* Panel Top Header */}
        <div
          className="h-14 shrink-0 px-3 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'rgb(var(--olly-left-border))' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {openWorkspaceSidebar && (
              <button
                type="button"
                onClick={openWorkspaceSidebar}
                title="Show workspace sidebar"
                aria-label="Show workspace sidebar"
                className="p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))] transition cursor-pointer"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
            )}
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-sm font-bold truncate">Direct Messages</h2>
              {totalUnread > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-brand-600 text-white text-[10px] font-bold">
                  {totalUnread}
                </span>
              )}
            </div>
          </div>

          {openCreateDmModal && (
            <button
              type="button"
              onClick={openCreateDmModal}
              title="New direct message"
              aria-label="New direct message"
              className="p-1.5 rounded-lg text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))] transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Search Conversations & Teammates */}
        <div className="p-3 pb-2">
          <div className="relative">
            <Search
              className="h-3.5 w-3.5 absolute left-2.5 top-2.5"
              style={{ color: 'rgb(var(--olly-left-muted))' }}
            />
            <input
              value={dmSearch}
              onChange={(e) => setDmSearch(e.target.value)}
              placeholder="Find a DM or teammate..."
              style={{
                backgroundColor: 'rgb(var(--olly-left-surface))',
                borderColor: 'rgb(var(--olly-left-border))',
                color: 'rgb(var(--olly-left-text))',
              }}
              className="w-full h-8 pl-8 pr-3 rounded-lg border text-xs placeholder:text-[rgb(var(--olly-left-muted))] focus:border-brand-500 outline-none"
            />
          </div>
        </div>

        {/* Conversations & Quick Teammates List */}
        <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4">
          <div>
            <div className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[rgb(var(--olly-left-muted))]">
              Conversations ({filteredDms.length})
            </div>
            {filteredDms.length === 0 ? (
              <p className="px-2 text-xs text-[rgb(var(--olly-left-muted))]">
                No direct conversations match your search.
              </p>
            ) : (
              <div className="space-y-1">
                {filteredDms.map((dm) => {
                  const dmOthers = dm.members.filter((m) => m.user.id !== currentUser?.id);
                  const dmLabel =
                    dm.name ||
                    dmOthers.map((o) => o.user.fullName).join(', ') ||
                    'Personal Notes';
                  const status = !dm.isGroup
                    ? dmOthers[0]?.user.presence?.status || 'offline'
                    : undefined;
                  const isActive = dm.id === resolvedId;

                  return (
                    <button
                      key={dm.id}
                      type="button"
                      onClick={() => navigate(`/app/dm/${dm.id}`)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition cursor-pointer ${
                        isActive
                          ? 'bg-brand-600 text-white shadow-xs'
                          : 'text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-surface))]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          name={dmLabel}
                          src={!dm.isGroup ? dmOthers[0]?.user.avatarUrl : undefined}
                          size="sm"
                          presence={status}
                        />
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold truncate">{dmLabel}</span>
                          <span
                            className={`block text-[10px] truncate ${
                              isActive ? 'text-white/80' : 'text-[rgb(var(--olly-left-muted))]'
                            }`}
                          >
                            {dm.isGroup
                              ? `Group · ${dm.members.length} members`
                              : status || 'offline'}
                          </span>
                        </span>
                      </span>
                      {(dm.unreadCount || 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold shrink-0">
                          {dm.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* All Workspace Teammates */}
          <div>
            <div className="flex items-center justify-between px-2 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[rgb(var(--olly-left-muted))]">
                Teammates ({otherMembers.length})
              </span>
              {openInviteModal && (
                <button
                  type="button"
                  onClick={openInviteModal}
                  className="text-[11px] font-medium text-brand-500 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <UserPlus className="h-3 w-3" /> Invite
                </button>
              )}
            </div>
            {otherMembers.length === 0 ? (
              <p className="px-2 text-xs text-[rgb(var(--olly-left-muted))]">
                No teammates found.
              </p>
            ) : (
              <div className="space-y-0.5">
                {otherMembers.map((m) => (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl hover:bg-[rgb(var(--olly-left-surface))] transition"
                  >
                    <button
                      type="button"
                      disabled={startingDmUserId === m.userId}
                      onClick={() => void startDirectWithUser(m.userId)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <Avatar
                        name={m.user.fullName}
                        src={m.user.avatarUrl}
                        size="xs"
                        presence={m.user.presence?.status || 'offline'}
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium truncate">{m.user.fullName}</span>
                        <span className="block text-[10px] text-[rgb(var(--olly-left-muted))] truncate">
                          {m.user.jobTitle || m.role.name}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => useProfileModalStore.getState().openProfile(m.userId)}
                      title={`View ${m.user.fullName}'s profile`}
                      className="px-2 py-1 rounded-lg text-[10px] font-medium text-[rgb(var(--olly-left-muted))] hover:text-[rgb(var(--olly-left-text))] hover:bg-[rgb(var(--olly-left-bg))] transition cursor-pointer shrink-0"
                    >
                      Profile
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Active Direct Message Thread Pane */}
      {!resolvedId || !activeDm ? (
        <div className={`${conversationId ? 'flex' : 'hidden md:flex'} flex-1 items-center justify-center`}>
          <EmptyState
            icon={<MessageSquare className="h-6 w-6" />}
            title="Select a direct message"
            description="Choose a conversation or teammate from the Direct Messages panel on the left."
          />
        </div>
      ) : (
        <div className={`${conversationId ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0 min-h-0`}>
          <div
            className="h-14 shrink-0 px-4 border-b flex items-center justify-between gap-3"
            style={{ borderColor: 'rgb(var(--olly-right-border))' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => navigate('/app/dm')}
                aria-label="Back to direct messages list"
                className="md:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={activeDm.isGroup}
                onClick={() => {
                  const targetId = others[0]?.user.id || currentUser?.id;
                  if (targetId && !activeDm.isGroup) {
                    useProfileModalStore.getState().openProfile(targetId);
                  }
                }}
                className={`flex items-center gap-2.5 min-w-0 text-left ${
                  !activeDm.isGroup ? 'hover:opacity-80 cursor-pointer' : 'cursor-default'
                }`}
                title={!activeDm.isGroup ? `View ${title}'s profile` : undefined}
              >
                <Avatar
                  name={title}
                  src={!activeDm.isGroup ? others[0]?.user.avatarUrl : undefined}
                  size="sm"
                  presence={!activeDm.isGroup ? others[0]?.user.presence?.status : undefined}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="font-bold text-sm truncate">{title}</h1>
                    {activeDm.isGroup && (
                      <Badge variant="neutral">
                        <Users className="h-3 w-3 mr-1" /> {activeDm.members.length}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {activeDm.isGroup ? 'Group conversation' : others[0]?.user.presence?.status || 'offline'}
                  </p>
                </div>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={() => void startHuddle()}>
                <Headphones className="h-3.5 w-3.5" /> Call
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Mute conversation"
                onClick={async () => {
                  await apiRequest(`/conversations/${resolvedId}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isMuted: !activeDm.selfMember?.isMuted }),
                  });
                  toast('Updated conversation mute preference', 'info');
                  void refreshSidebar();
                }}
              >
                <BellOff className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Archive conversation"
                onClick={async () => {
                  await apiRequest(`/conversations/${resolvedId}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isArchived: !activeDm.selfMember?.isArchived }),
                  });
                  toast('Conversation archived', 'info');
                  void refreshSidebar();
                }}
              >
                <Archive className="h-4 w-4" />
              </Button>
              {activeDm.isGroup && (
                <Button
                  size="icon"
                  variant="ghost"
                  title="Leave group"
                  onClick={async () => {
                    await apiRequest(`/conversations/${resolvedId}/leave`, { method: 'DELETE' });
                    await refreshSidebar();
                    navigate('/app');
                  }}
                >
                  <LogOut className="h-4 w-4 text-rose-500" />
                </Button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-4">
            {loading ? (
              <Skeleton className="h-32 w-full" />
            ) : messages.length === 0 ? (
              <EmptyState
                icon={<MessageSquare className="h-6 w-6" />}
                title={`Say hello to ${title}`}
                description="Messages here are private to conversation participants."
              />
            ) : (
              <MessageFeed
                messages={messages}
                onRefresh={() => void loadMessages()}
                onOpenThread={async (msg) => {
                  const res = await apiRequest<{ root: MessageItem; replies: MessageItem[] }>(
                    `/messages/${msg.id}/threads`
                  );
                  setThreadRoot(res.root);
                  setThreadReplies(res.replies);
                }}
              />
            )}
            <div ref={bottomRef} />
          </div>

          {Object.values(typingUsers).length > 0 && (
            <div className="px-4 pb-1 text-xs text-slate-500 italic">
              {Object.values(typingUsers).join(', ')} typing...
            </div>
          )}

          <div className="p-3 pt-1">
            <MessageComposer
              conversationId={resolvedId}
              placeholder={`Message ${title}`}
              onSent={() => void loadMessages()}
            />
          </div>
        </div>
      )}

      {threadRoot && (
        <aside className="w-80 border-l border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col p-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <span className="font-semibold text-sm">Thread</span>
            <button onClick={() => setThreadRoot(null)} className="text-xs text-slate-500">
              Close
            </button>
          </div>
          <div className="flex-1 overflow-y-auto py-3 space-y-2">
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 text-xs">
              <strong>{threadRoot.sender.fullName}</strong>
              <p className="mt-1">{threadRoot.content}</p>
            </div>
            <MessageFeed messages={threadReplies} onRefresh={() => void loadMessages()} />
          </div>
        </aside>
      )}
    </div>
  );
}
