import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  MessageSquareReply,
  SmilePlus,
  Pin,
  Bookmark,
  Forward,
  Pencil,
  Trash2,
  CheckSquare,
  Download,
  Sparkles,
} from 'lucide-react';
import { apiFetchRaw, apiRequest } from '@/lib/api';
import { Avatar, Badge, Button, Modal, useToast } from '@/components/ui/Primitives';
import { useAuthStore } from '@/stores/authStore';
import { useProfileModalStore } from '@/stores/profileModalStore';

export interface MessageItem {
  id: string;
  content: string;
  channelId?: string | null;
  conversationId?: string | null;
  parentMessageId?: string | null;
  isEdited: boolean;
  isPinned: boolean;
  isAiGenerated: boolean;
  createdAt: string;
  sender: {
    id: string;
    fullName: string;
    displayName?: string | null;
    avatarUrl?: string | null;
    jobTitle?: string | null;
    presence?: { status: string } | null;
  };
  reactions?: Array<{ id: string; emoji: string; userId: string; user?: { id: string; fullName: string } }>;
  attachments?: Array<{
    id: string;
    file: { id: string; originalName: string; mimeType: string; sizeBytes: number };
  }>;
  threadMeta?: { replyCount: number; isResolved: boolean } | null;
}

const REACTION_CHOICES = ['👍', '❤️', '🚀', '🎉', '👀', '✅'];

function renderFormattedText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|@[a-zA-Z0-9._-]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-xs">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span key={idx} className="px-1 rounded bg-brand-100 dark:bg-brand-950 text-brand-700 dark:text-brand-300 font-medium">
          {part}
        </span>
      );
    }
    return part;
  });
}

export function MessageFeed({
  messages,
  onOpenThread,
  onRefresh,
  editingId,
  setEditingId,
}: {
  messages: MessageItem[];
  onOpenThread?: (msg: MessageItem) => void;
  onRefresh: () => void;
  editingId?: string | null;
  setEditingId?: (id: string | null) => void;
}) {
  const currentUser = useAuthStore((s) => s.user);
  const compactMode = useAuthStore((s) => s.compactMode);
  const { toast } = useToast();
  const outletCtx = useOutletContext<{
    channels?: Array<{ id: string; name: string }>;
  } | null>();
  const [editDraft, setEditDraft] = useState('');
  const [pickerMsgId, setPickerMsgId] = useState<string | null>(null);
  const [forwardMsg, setForwardMsg] = useState<MessageItem | null>(null);
  const [forwardChannelId, setForwardChannelId] = useState('');

  async function toggleReaction(messageId: string, emoji: string) {
    await apiRequest(`/messages/${messageId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    setPickerMsgId(null);
    onRefresh();
  }

  async function saveEdit(messageId: string) {
    if (!editDraft.trim()) return;
    await apiRequest(`/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ content: editDraft }),
    });
    setEditingId?.(null);
    onRefresh();
  }

  async function deleteMsg(messageId: string) {
    await apiRequest(`/messages/${messageId}`, { method: 'DELETE' });
    toast('Message deleted', 'info');
    onRefresh();
  }

  async function togglePin(messageId: string) {
    try {
      const res = await apiRequest<{ pinned: boolean }>(`/messages/${messageId}/pin`, { method: 'POST' });
      toast(res.pinned ? 'Message pinned' : 'Message unpinned', 'success');
      onRefresh();
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Cannot pin message', 'error');
    }
  }

  async function toggleBookmark(messageId: string) {
    const res = await apiRequest<{ bookmarked: boolean }>(`/messages/${messageId}/bookmark`, {
      method: 'POST',
    });
    toast(res.bookmarked ? 'Saved to Later' : 'Removed from Saved', 'success');
  }

  async function createTaskFromMessage(msg: MessageItem) {
    try {
      await apiRequest('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: msg.content.slice(0, 100),
          description: `Created from message by ${msg.sender.fullName}:\n\n${msg.content}`,
          channelId: msg.channelId,
          sourceMessageId: msg.id,
        }),
      });
      toast('Task created from message', 'success');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Failed to create task', 'error');
    }
  }

  async function downloadFile(fileId: string, originalName: string) {
    const res = await apiFetchRaw(`/files/${fileId}/download`);
    if (!res.ok) {
      toast('Unable to download file', 'error');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = originalName;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={compactMode ? 'space-y-1.5' : 'space-y-3'}>
      {messages.map((msg) => {
        const isEditing = editingId === msg.id;
        const groupedReactions = new Map<string, { count: number; users: string[]; reactedByMe: boolean }>();
        for (const r of msg.reactions || []) {
          const entry = groupedReactions.get(r.emoji) || { count: 0, users: [], reactedByMe: false };
          entry.count += 1;
          if (r.user?.fullName) entry.users.push(r.user.fullName);
          if (r.userId === currentUser?.id) entry.reactedByMe = true;
          groupedReactions.set(r.emoji, entry);
        }

        return (
          <div
            key={msg.id}
            className="group relative flex items-start gap-3 px-3 py-2 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/50 transition"
          >
            <button
              type="button"
              onClick={() => useProfileModalStore.getState().openProfile(msg.sender.id)}
              className="shrink-0 rounded-lg focus:outline-none cursor-pointer"
              title={`View ${msg.sender.fullName}'s profile`}
            >
              <Avatar
                name={msg.sender.fullName}
                src={msg.sender.avatarUrl}
                size={compactMode ? 'sm' : 'md'}
                presence={msg.sender.presence?.status}
              />
            </button>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => useProfileModalStore.getState().openProfile(msg.sender.id)}
                  className="text-sm font-semibold text-slate-900 dark:text-white hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer text-left"
                >
                  {msg.sender.fullName}
                </button>
                {msg.sender.jobTitle && (
                  <span className="text-[11px] text-slate-400">{msg.sender.jobTitle}</span>
                )}
                <span className="text-[11px] text-slate-400">
                  {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
                {msg.isEdited && <span className="text-[11px] text-slate-400">(edited)</span>}
                {msg.isPinned && <Badge variant="warning">Pinned</Badge>}
                {msg.isAiGenerated && (
                  <Badge variant="brand">
                    <Sparkles className="h-3 w-3 mr-1" /> AI
                  </Badge>
                )}
              </div>

              {isEditing ? (
                <div className="mt-2 space-y-2">
                  <textarea
                    rows={2}
                    value={editDraft || msg.content}
                    onChange={(e) => setEditDraft(e.target.value)}
                    className="w-full rounded-lg border border-brand-400 bg-white dark:bg-slate-900 p-2 text-sm outline-none"
                  />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void saveEdit(msg.id)}>Save</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingId?.(null)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <p className="mt-0.5 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                  {renderFormattedText(msg.content)}
                </p>
              )}

              {/* Attachments */}
              {msg.attachments && msg.attachments.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {msg.attachments.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => void downloadFile(att.file.id, att.file.originalName)}
                      className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs hover:border-brand-400 transition"
                    >
                      <Download className="h-3.5 w-3.5 text-brand-600" />
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {att.file.originalName}
                      </span>
                      <span className="text-slate-400">
                        ({Math.max(1, Math.round(att.file.sizeBytes / 1024))} KB)
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Reactions */}
              {groupedReactions.size > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Array.from(groupedReactions.entries()).map(([emoji, info]) => (
                    <button
                      key={emoji}
                      title={info.users.join(', ')}
                      onClick={() => void toggleReaction(msg.id, emoji)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition ${
                        info.reactedByMe
                          ? 'bg-brand-50 dark:bg-brand-950/60 border-brand-300 dark:border-brand-700 text-brand-700 dark:text-brand-300'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span>{emoji}</span>
                      <span className="font-medium">{info.count}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Thread reply pill */}
              {msg.threadMeta && msg.threadMeta.replyCount > 0 && onOpenThread && (
                <button
                  type="button"
                  onClick={() => onOpenThread(msg)}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 dark:text-brand-400 hover:underline"
                >
                  <MessageSquareReply className="h-3.5 w-3.5" />
                  {msg.threadMeta.replyCount} {msg.threadMeta.replyCount === 1 ? 'reply' : 'replies'}
                  {msg.threadMeta.isResolved && <Badge variant="success">Resolved</Badge>}
                </button>
              )}
            </div>

            {/* Hover action toolbar */}
            <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 absolute -top-3 right-3 z-20 flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-md transition">
              <button
                type="button"
                title="Add reaction"
                onClick={() => setPickerMsgId(pickerMsgId === msg.id ? null : msg.id)}
                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              >
                <SmilePlus className="h-3.5 w-3.5" />
              </button>
              {onOpenThread && (
                <button
                  type="button"
                  title="Reply in thread"
                  onClick={() => onOpenThread(msg)}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                >
                  <MessageSquareReply className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                title="Bookmark / Save for later"
                onClick={() => void toggleBookmark(msg.id)}
                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              >
                <Bookmark className="h-3.5 w-3.5" />
              </button>
              {outletCtx?.channels && outletCtx.channels.length > 0 && (
                <button
                  type="button"
                  title="Forward message to channel"
                  onClick={() => {
                    setForwardMsg(msg);
                    setForwardChannelId(outletCtx.channels?.[0]?.id || '');
                  }}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                >
                  <Forward className="h-3.5 w-3.5" />
                </button>
              )}
              {msg.channelId && (
                <button
                  type="button"
                  title="Pin to channel"
                  onClick={() => void togglePin(msg.id)}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                title="Create task from message"
                onClick={() => void createTaskFromMessage(msg)}
                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              >
                <CheckSquare className="h-3.5 w-3.5" />
              </button>
              {msg.sender.id === currentUser?.id && (
                <>
                  <button
                    type="button"
                    title="Edit message"
                    onClick={() => {
                      setEditDraft(msg.content);
                      setEditingId?.(msg.id);
                    }}
                    className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete message"
                    onClick={() => void deleteMsg(msg.id)}
                    className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950 text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>

            {pickerMsgId === msg.id && (
              <div className="absolute right-3 top-6 z-30 flex gap-1 p-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg">
                {REACTION_CHOICES.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => void toggleReaction(msg.id, em)}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-base"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <Modal open={Boolean(forwardMsg)} onClose={() => setForwardMsg(null)} title="Forward message">
        {forwardMsg && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!forwardChannelId) return;
              await apiRequest('/messages', {
                method: 'POST',
                body: JSON.stringify({
                  channelId: forwardChannelId,
                  content: `Forwarded from ${forwardMsg.sender.fullName}:\n> ${forwardMsg.content}`,
                }),
              });
              setForwardMsg(null);
              toast('Message forwarded', 'success');
              onRefresh();
            }}
            className="space-y-4"
          >
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs">
              <strong>{forwardMsg.sender.fullName}:</strong> {forwardMsg.content}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Destination channel</label>
              <select
                value={forwardChannelId}
                onChange={(e) => setForwardChannelId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                {(outletCtx?.channels || []).map((c) => (
                  <option key={c.id} value={c.id}>#{c.name}</option>
                ))}
              </select>
            </div>
            <Button type="submit" className="w-full">Forward Message</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
