import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Bookmark, FileText, MessageSquareReply, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Badge, Button, Card, EmptyState, Skeleton, useToast } from '@/components/ui/Primitives';
import { MessageComposer } from '@/components/MessageComposer';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  linkUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

export function ActivityPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState<'notifications' | 'saved' | 'drafts'>('notifications');
  const [typeFilter, setTypeFilter] = useState<'all' | 'mention' | 'thread_reply' | 'task' | 'meeting'>('all');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [bookmarks, setBookmarks] = useState<Array<{ id: string; message: { id: string; content: string; sender: { fullName: string }; channel?: { id: string; name: string } } }>>([]);
  const [drafts, setDrafts] = useState<Array<{ id: string; content: string; channelId?: string | null; updatedAt: string }>>([]);
  const [dndEnabled, setDndEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const [n, b, d, p] = await Promise.all([
        apiRequest<{ items: NotificationItem[] }>('/notifications'),
        apiRequest<typeof bookmarks>('/messages/bookmarks/list'),
        apiRequest<typeof drafts>('/messages/drafts/list'),
        apiRequest<{ dndEnabled: boolean }>('/notifications/preferences'),
      ]);
      setNotifications(n.items);
      setBookmarks(b);
      setDrafts(d);
      setDndEnabled(p.dndEnabled);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function markAllRead() {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    toast('All notifications marked read', 'success');
    void load();
  }

  async function toggleDnd() {
    await apiRequest('/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify({ dndEnabled: !dndEnabled }),
    });
    setDndEnabled(!dndEnabled);
    toast(!dndEnabled ? 'Do Not Disturb enabled' : 'Do Not Disturb disabled', 'info');
  }

  const filteredNotifications =
    typeFilter === 'all' ? notifications : notifications.filter((n) => n.type === typeFilter);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Activity &amp; Saved</h1>
          <p className="text-sm text-slate-500">Mentions, thread replies, task/meeting alerts, saved items, and drafts.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant={dndEnabled ? 'danger' : 'outline'} onClick={() => void toggleDnd()}>
            {dndEnabled ? 'DND Active' : 'Enable DND'}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void markAllRead()}>
            <CheckCheck className="h-4 w-4" /> Mark all read
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          ['notifications', `Notifications (${notifications.filter((n) => !n.isRead).length} unread)`],
          ['saved', `Saved / Later (${bookmarks.length})`],
          ['drafts', `Drafts (${drafts.length})`],
        ].map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k as typeof tab)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
              tab === k ? 'bg-brand-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'notifications' && (
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All'],
              ['mention', '@Mentions'],
              ['thread_reply', 'Thread Replies'],
              ['task', 'Tasks'],
              ['meeting', 'Meetings'],
            ] as const
          ).map(([f, label]) => (
            <button
              key={f}
              onClick={() => setTypeFilter(f)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                typeFilter === f
                  ? 'bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : tab === 'notifications' ? (
        filteredNotifications.length === 0 ? (
          <EmptyState icon={<Bell className="h-6 w-6" />} title="All caught up" description="You have no matching notifications right now." />
        ) : (
          <div className="space-y-2">
            {filteredNotifications.map((n) => (
              <Card key={n.id} className={`p-4 flex items-start justify-between gap-4 ${!n.isRead ? 'border-brand-400' : ''}`}>
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant={n.isRead ? 'neutral' : 'brand'}>{n.type}</Badge>
                    <span className="font-semibold text-sm">{n.title}</span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{n.body}</p>
                  {n.linkUrl && (
                    <Link to={n.linkUrl} className="inline-block mt-2 text-xs text-brand-600 hover:underline">
                      Open in workspace →
                    </Link>
                  )}
                </div>
                {!n.isRead && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await apiRequest(`/notifications/${n.id}/read`, { method: 'PATCH' });
                      void load();
                    }}
                  >
                    Mark read
                  </Button>
                )}
              </Card>
            ))}
          </div>
        )
      ) : tab === 'saved' ? (
        bookmarks.length === 0 ? (
          <EmptyState icon={<Bookmark className="h-6 w-6" />} title="No saved items" description="Bookmark messages to revisit them here later." />
        ) : (
          <div className="space-y-2">
            {bookmarks.map((b) => (
              <Card key={b.id} className="p-4">
                <div className="text-xs font-semibold">{b.message.sender.fullName}</div>
                <p className="text-sm mt-1">{b.message.content}</p>
              </Card>
            ))}
          </div>
        )
      ) : drafts.length === 0 ? (
        <EmptyState icon={<FileText className="h-6 w-6" />} title="No unsent drafts" description="Unsent composer drafts are saved automatically." />
      ) : (
        <div className="space-y-2">
          {drafts.map((d) => (
            <Card key={d.id} className="p-4">
              <p className="text-sm">{d.content}</p>
              <span className="text-xs text-slate-400">Updated {new Date(d.updatedAt).toLocaleString()}</span>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function ThreadsPage() {
  const { toast } = useToast();
  const [threads, setThreads] = useState<Array<{
    id: string;
    replyCount: number;
    isResolved: boolean;
    rootMessage: {
      id: string;
      channelId?: string | null;
      conversationId?: string | null;
      content: string;
      sender: { fullName: string };
      channel?: { id: string; name: string } | null;
      replies: Array<{ id: string; content: string; sender: { fullName: string }; createdAt: string }>;
    };
  }>>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const data = await apiRequest<typeof threads>('/messages/threads/all');
      setThreads(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Threads</h1>
        <p className="text-sm text-slate-500">All discussions you started, replied to, or follow.</p>
      </div>

      {loading ? (
        <Skeleton className="h-44 w-full" />
      ) : threads.length === 0 ? (
        <EmptyState
          icon={<MessageSquareReply className="h-6 w-6" />}
          title="No active threads"
          description="Reply to any message in a channel or DM to start a focused thread."
        />
      ) : (
        <div className="space-y-4">
          {threads.map((th) => (
            <Card key={th.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-sm">{th.rootMessage.sender.fullName}</span>
                  {th.rootMessage.channel && (
                    <Link to={`/app/channels/${th.rootMessage.channel.id}`}>
                      <Badge variant="brand">#{th.rootMessage.channel.name}</Badge>
                    </Link>
                  )}
                  {th.isResolved && <Badge variant="success"><CheckCircle2 className="h-3 w-3 mr-1" /> Resolved</Badge>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">{th.replyCount} replies</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await apiRequest(`/messages/${th.rootMessage.id}/threads/resolve`, {
                        method: 'POST',
                        body: JSON.stringify({ resolved: !th.isResolved }),
                      });
                      toast(th.isResolved ? 'Thread reopened' : 'Thread marked resolved', 'success');
                      void load();
                    }}
                  >
                    {th.isResolved ? 'Reopen' : 'Resolve'}
                  </Button>
                </div>
              </div>
              <p className="text-sm text-slate-800 dark:text-slate-200">{th.rootMessage.content}</p>
              <div className="pl-4 border-l-2 border-slate-200 dark:border-slate-800 space-y-2">
                {th.rootMessage.replies.map((r) => (
                  <div key={r.id} className="text-xs">
                    <span className="font-semibold">{r.sender.fullName}: </span>
                    <span className="text-slate-600 dark:text-slate-300">{r.content}</span>
                  </div>
                ))}
              </div>
              <MessageComposer
                channelId={th.rootMessage.channelId ?? undefined}
                conversationId={th.rootMessage.conversationId ?? undefined}
                parentMessageId={th.rootMessage.id}
                placeholder="Reply to thread..."
                onSent={() => void load()}
              />
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
