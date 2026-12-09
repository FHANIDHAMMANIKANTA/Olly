import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { MessageSquare, Headphones, BellOff, Archive, LogOut, Users } from 'lucide-react';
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
  selfMember?: { isMuted: boolean; isArchived: boolean };
  members: Array<{
    user: { id: string; fullName: string; avatarUrl?: string | null; presence?: { status: string } | null };
  }>;
}

export function DirectMessagePage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const currentUser = useAuthStore((s) => s.user);
  const { dms, refreshSidebar } = useOutletContext<{
    dms: DmListItem[];
    refreshSidebar: () => Promise<void>;
  }>();

  const resolvedId = conversationId || dms[0]?.id;
  const activeDm = dms.find((d) => d.id === resolvedId);

  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [threadRoot, setThreadRoot] = useState<MessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<MessageItem[]>([]);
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
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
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

  if (!resolvedId || !activeDm) {
    return (
      <EmptyState
        icon={<MessageSquare className="h-6 w-6" />}
        title="No direct conversations yet"
        description="Click the + button next to Direct Messages in the sidebar to message a teammate or create a group."
      />
    );
  }

  const others = activeDm.members.filter((m) => m.user.id !== currentUser?.id);
  const title = activeDm.name || others.map((o) => o.user.fullName).join(', ') || 'Personal Notes';

  async function startHuddle() {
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

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-transparent">
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <div
          className="h-14 shrink-0 px-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'rgb(var(--olly-right-border))' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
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
          <MessageComposer
            conversationId={resolvedId}
            parentMessageId={threadRoot.id}
            placeholder="Reply..."
            onSent={async () => {
              const res = await apiRequest<{ root: MessageItem; replies: MessageItem[] }>(
                `/messages/${threadRoot.id}/threads`
              );
              setThreadReplies(res.replies);
            }}
          />
        </aside>
      )}
    </div>
  );
}
