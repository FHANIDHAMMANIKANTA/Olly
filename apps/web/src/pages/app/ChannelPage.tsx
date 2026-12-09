import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  Hash,
  Lock,
  Users,
  Pin,
  Search,
  Headphones,
  Info,
  X,
  BellOff,
  Bell,
  Archive,
  LogOut,
  CheckCircle2,
  UserPlus,
} from 'lucide-react';
import { SOCKET_EVENTS } from '@olly/shared';
import { apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { MessageComposer } from '@/components/MessageComposer';
import { MessageFeed, type MessageItem } from '@/components/MessageFeed';
import { Avatar, Badge, Button, EmptyState, Input, Modal, Skeleton, useToast } from '@/components/ui/Primitives';
import { useProfileModalStore } from '@/stores/profileModalStore';

interface ChannelDetail {
  id: string;
  name: string;
  description: string;
  topic: string;
  type: string;
  isPrivate: boolean;
  isArchived: boolean;
  members: Array<{
    userId: string;
    role: string;
    isMuted: boolean;
    user: { id: string; fullName: string; email: string; jobTitle?: string | null; avatarUrl?: string | null; presence?: { status: string } | null };
  }>;
  pinnedMessages: Array<{ id: string; message: { id: string; content: string; sender: { fullName: string } } }>;
}

export function ChannelPage() {
  const { channelId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { channels, members: wsMembers, refreshSidebar } = useOutletContext<{
    channels: Array<{ id: string; name: string }>;
    members: Array<{ userId: string; user: { id: string; fullName: string; email: string } }>;
    refreshSidebar: () => Promise<void>;
  }>();

  const resolvedChannelId = channelId || channels[0]?.id;

  const [channel, setChannel] = useState<ChannelDetail | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [channelSearch, setChannelSearch] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);

  // Right contextual panel
  const [rightPanel, setRightPanel] = useState<'none' | 'details' | 'thread'>('none');
  const [threadRoot, setThreadRoot] = useState<MessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<MessageItem[]>([]);
  const [threadFollowing, setThreadFollowing] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadChannel = useCallback(async () => {
    if (!resolvedChannelId) return;
    try {
      const [ch, msgs] = await Promise.all([
        apiRequest<ChannelDetail>(`/channels/${resolvedChannelId}`),
        apiRequest<MessageItem[]>(`/messages?channelId=${resolvedChannelId}`),
      ]);
      setChannel(ch);
      setMessages(msgs);
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Unable to load channel', 'error');
    } finally {
      setLoading(false);
    }
  }, [resolvedChannelId, toast]);

  useEffect(() => {
    setLoading(true);
    setRightPanel('none');
    void loadChannel();
  }, [loadChannel]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const loadThread = useCallback(async (rootId: string) => {
    const res = await apiRequest<{
      root: MessageItem;
      replies: MessageItem[];
      isFollowing: boolean;
    }>(`/messages/${rootId}/threads`);
    setThreadRoot(res.root);
    setThreadReplies(res.replies);
    setThreadFollowing(res.isFollowing);
  }, []);

  // Real-time Socket.IO room subscription
  useEffect(() => {
    const sock = getSocket();
    if (!sock || !resolvedChannelId) return;

    sock.emit(SOCKET_EVENTS.ROOM_JOIN, { type: 'channel', id: resolvedChannelId });

    const onNew = (msg: MessageItem) => {
      if (msg.channelId !== resolvedChannelId) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    };
    const onUpdate = (msg: MessageItem) => {
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
    };
    const onDelete = (payload: { messageId: string }) => {
      setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
    };
    const onReaction = () => {
      void loadChannel();
    };
    const onThreadReply = (payload: { parentMessageId: string; reply: MessageItem }) => {
      void loadChannel();
      if (threadRoot?.id === payload.parentMessageId) {
        void loadThread(payload.parentMessageId);
      }
    };
    const onTypingStart = (p: { userId: string; fullName: string; channelId?: string }) => {
      if (p.channelId === resolvedChannelId) {
        setTypingUsers((prev) => ({ ...prev, [p.userId]: p.fullName }));
      }
    };
    const onTypingStop = (p: { userId: string; channelId?: string }) => {
      if (p.channelId === resolvedChannelId) {
        setTypingUsers((prev) => {
          const next = { ...prev };
          delete next[p.userId];
          return next;
        });
      }
    };

    sock.on(SOCKET_EVENTS.MESSAGE_NEW, onNew);
    sock.on(SOCKET_EVENTS.MESSAGE_UPDATE, onUpdate);
    sock.on(SOCKET_EVENTS.MESSAGE_DELETE, onDelete);
    sock.on(SOCKET_EVENTS.MESSAGE_REACTION, onReaction);
    sock.on(SOCKET_EVENTS.THREAD_REPLY, onThreadReply);
    sock.on(SOCKET_EVENTS.TYPING_START, onTypingStart);
    sock.on(SOCKET_EVENTS.TYPING_STOP, onTypingStop);

    return () => {
      sock.emit(SOCKET_EVENTS.ROOM_LEAVE, { type: 'channel', id: resolvedChannelId });
      sock.off(SOCKET_EVENTS.MESSAGE_NEW, onNew);
      sock.off(SOCKET_EVENTS.MESSAGE_UPDATE, onUpdate);
      sock.off(SOCKET_EVENTS.MESSAGE_DELETE, onDelete);
      sock.off(SOCKET_EVENTS.MESSAGE_REACTION, onReaction);
      sock.off(SOCKET_EVENTS.THREAD_REPLY, onThreadReply);
      sock.off(SOCKET_EVENTS.TYPING_START, onTypingStart);
      sock.off(SOCKET_EVENTS.TYPING_STOP, onTypingStop);
    };
  }, [resolvedChannelId, loadChannel, loadThread, threadRoot?.id]);

  async function startChannelHuddle() {
    if (!channel) return;
    try {
      const meeting = await apiRequest<{ id: string }>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title: `#${channel.name} Huddle`,
          channelId: channel.id,
          isHuddle: true,
        }),
      });
      navigate(`/app/huddles?join=${meeting.id}`);
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Unable to start huddle', 'error');
    }
  }

  async function toggleMuteChannel() {
    if (!channel) return;
    const currentlyMuted = channel.members.some((m) => m.isMuted);
    await apiRequest(`/channels/${channel.id}/preferences`, {
      method: 'PATCH',
      body: JSON.stringify({ isMuted: !currentlyMuted }),
    });
    toast(currentlyMuted ? 'Channel unmuted' : 'Channel muted', 'info');
    void loadChannel();
  }

  async function archiveChannel() {
    if (!channel) return;
    if (!channel.isArchived && !window.confirm(`Archive #${channel.name}? It will be hidden from the active channel list.`)) {
      return;
    }
    await apiRequest(`/channels/${channel.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isArchived: !channel.isArchived }),
    });
    toast(channel.isArchived ? 'Channel unarchived' : 'Channel archived', 'info');
    await refreshSidebar();
    void loadChannel();
  }

  async function leaveChannel() {
    if (!channel) return;
    await apiRequest(`/channels/${channel.id}/leave`, { method: 'POST' });
    toast(`Left #${channel.name}`, 'info');
    await refreshSidebar();
    navigate('/app');
  }

  const filteredMessages = channelSearch.trim()
    ? messages.filter((m) => m.content.toLowerCase().includes(channelSearch.toLowerCase()))
    : messages;

  if (!resolvedChannelId) {
    return (
      <EmptyState
        icon={<Hash className="h-6 w-6" />}
        title="No channel selected"
        description="Select a channel from the sidebar or create a new one."
      />
    );
  }

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Main Chat Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-transparent">
        {/* Channel Header */}
        <div
          className="h-14 shrink-0 px-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'rgb(var(--olly-right-border))' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {channel?.isPrivate ? (
              <Lock className="h-4 w-4 text-slate-500 shrink-0" />
            ) : (
              <Hash className="h-4 w-4 text-slate-500 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                  {channel?.name || 'Loading...'}
                </h1>
                <Badge variant={channel?.isPrivate ? 'warning' : 'success'}>
                  {channel?.isPrivate ? 'Private' : 'Public'}
                </Badge>
                {channel?.type && channel.type !== 'public' && channel.type !== 'private' && (
                  <Badge variant="brand">{channel.type}</Badge>
                )}
                {channel?.isArchived && <Badge variant="warning">Archived</Badge>}
              </div>
              {channel?.description && (
                <p className="text-[11px] text-slate-500 truncate">{channel.description}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {showSearchBar && (
              <input
                value={channelSearch}
                onChange={(e) => setChannelSearch(e.target.value)}
                placeholder="Filter messages..."
                className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-xs outline-none"
              />
            )}
            <Button
              size="icon"
              variant="ghost"
              title="Search channel history"
              onClick={() => setShowSearchBar((v) => !v)}
            >
              <Search className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="outline" onClick={() => void startChannelHuddle()}>
              <Headphones className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Huddle</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setRightPanel(rightPanel === 'details' ? 'none' : 'details')}
            >
              <Users className="h-4 w-4" />
              <span className="text-xs">{channel?.members.length || 0}</span>
            </Button>
            <Button
              size="icon"
              variant="ghost"
              title="Channel details"
              onClick={() => setRightPanel(rightPanel === 'details' ? 'none' : 'details')}
            >
              <Info className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto px-3 py-4">
          {loading ? (
            <div className="space-y-4 p-4">
              <Skeleton className="h-14 w-3/4" />
              <Skeleton className="h-14 w-2/3" />
              <Skeleton className="h-14 w-1/2" />
            </div>
          ) : filteredMessages.length === 0 ? (
            <EmptyState
              icon={<Hash className="h-6 w-6" />}
              title={`Welcome to #${channel?.name || 'channel'}`}
              description={channel?.description || 'Send the first message to start the conversation.'}
            />
          ) : (
            <MessageFeed
              messages={filteredMessages}
              editingId={editingId}
              setEditingId={setEditingId}
              onRefresh={() => void loadChannel()}
              onOpenThread={(msg) => {
                setRightPanel('thread');
                void loadThread(msg.id);
              }}
            />
          )}
          <div ref={bottomRef} />
        </div>

        {/* Typing Indicator */}
        {Object.values(typingUsers).length > 0 && (
          <div className="px-4 pb-1 text-xs text-slate-500 italic">
            {Object.values(typingUsers).join(', ')} typing...
          </div>
        )}

        {/* Composer */}
        {!channel?.isArchived && (
          <div className="p-3 pt-1 shrink-0">
            <MessageComposer
              channelId={resolvedChannelId}
              placeholder={`Message #${channel?.name || 'channel'}`}
              onSent={() => void loadChannel()}
              onEditLast={() => {
                const last = [...messages].reverse()[0];
                if (last) setEditingId(last.id);
              }}
            />
          </div>
        )}
      </div>

      {/* Contextual Right Sidebar: Thread or Channel Details */}
      {rightPanel !== 'none' && (
        <aside className="w-full sm:w-80 lg:w-96 border-l border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col shrink-0 absolute inset-0 sm:static z-30">
          <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-semibold text-sm">
              {rightPanel === 'thread' ? 'Thread' : `#${channel?.name} Details`}
            </h2>
            <button
              onClick={() => setRightPanel('none')}
              className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {rightPanel === 'thread' && threadRoot ? (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await apiRequest(`/messages/${threadRoot.id}/threads/follow`, {
                      method: 'POST',
                      body: JSON.stringify({ follow: !threadFollowing }),
                    });
                    setThreadFollowing(!threadFollowing);
                  }}
                >
                  {threadFollowing ? 'Following' : 'Follow thread'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const resolved = !threadRoot.threadMeta?.isResolved;
                    await apiRequest(`/messages/${threadRoot.id}/threads/resolve`, {
                      method: 'POST',
                      body: JSON.stringify({ resolved }),
                    });
                    void loadThread(threadRoot.id);
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {threadRoot.threadMeta?.isResolved ? 'Resolved' : 'Mark Resolved'}
                </Button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                <div className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-semibold">{threadRoot.sender.fullName}</div>
                  <p className="text-sm mt-1">{threadRoot.content}</p>
                </div>
                <div className="text-[11px] uppercase tracking-wider text-slate-400 px-1">
                  {threadReplies.length} Replies
                </div>
                <MessageFeed messages={threadReplies} onRefresh={() => void loadThread(threadRoot.id)} />
              </div>
              <div className="p-3">
                <MessageComposer
                  channelId={resolvedChannelId}
                  parentMessageId={threadRoot.id}
                  placeholder="Reply in thread..."
                  onSent={() => void loadThread(threadRoot.id)}
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 space-y-6 text-sm">
              <div>
                <h3 className="text-xs font-semibold uppercase text-slate-400 mb-2">Actions</h3>
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" variant="outline" onClick={() => setShowAddMember(true)}>
                    <UserPlus className="h-3.5 w-3.5" /> Add member
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void toggleMuteChannel()}>
                    {channel?.members.some((m) => m.isMuted) ? (
                      <><Bell className="h-3.5 w-3.5" /> Unmute</>
                    ) : (
                      <><BellOff className="h-3.5 w-3.5" /> Mute</>
                    )}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void archiveChannel()}>
                    <Archive className="h-3.5 w-3.5" /> {channel?.isArchived ? 'Unarchive' : 'Archive'}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => void leaveChannel()}>
                    <LogOut className="h-3.5 w-3.5" /> Leave
                  </Button>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase text-slate-400 mb-2 flex items-center gap-1.5">
                  <Pin className="h-3.5 w-3.5" /> Pinned Messages ({channel?.pinnedMessages.length || 0})
                </h3>
                {channel?.pinnedMessages.length ? (
                  <div className="space-y-2">
                    {channel.pinnedMessages.map((pm) => (
                      <div key={pm.id} className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                        <div className="font-semibold">{pm.message.sender.fullName}</div>
                        <p className="text-slate-600 dark:text-slate-400 mt-0.5">{pm.message.content}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No pinned messages.</p>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase text-slate-400 mb-2">
                  Members ({channel?.members.length || 0})
                </h3>
                <div className="space-y-1.5">
                  {channel?.members.map((m) => (
                    <button
                      key={m.userId}
                      type="button"
                      onClick={() => useProfileModalStore.getState().openProfile(m.userId)}
                      className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition text-left cursor-pointer"
                    >
                      <Avatar name={m.user.fullName} src={m.user.avatarUrl} size="sm" presence={m.user.presence?.status} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{m.user.fullName}</div>
                        <div className="text-[11px] text-slate-400 truncate">{m.user.jobTitle || m.role}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </aside>
      )}

      <Modal open={showAddMember} onClose={() => setShowAddMember(false)} title="Add member to channel">
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {wsMembers.map((m) => (
            <button
              key={m.userId}
              onClick={async () => {
                await apiRequest(`/channels/${resolvedChannelId}/members`, {
                  method: 'POST',
                  body: JSON.stringify({ userId: m.userId }),
                });
                setShowAddMember(false);
                toast(`Added ${m.user.fullName}`, 'success');
                void loadChannel();
              }}
              className="w-full text-left p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-sm"
            >
              <span>{m.user.fullName}</span>
              <span className="text-xs text-slate-400">{m.user.email}</span>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
