import React, { useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  FileCode2,
  List,
  ListOrdered,
  Quote,
  Link2,
  Eye,
  Smile,
  Paperclip,
  Mic,
  Square,
  Clock,
  Send,
  X,
  FileText,
  AtSign,
} from 'lucide-react';
import { SOCKET_EVENTS } from '@olly/shared';
import { apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Button, useToast } from '@/components/ui/Primitives';

const QUICK_EMOJIS = [
  '👍', '❤️', '🚀', '🎉', '🔥', '👀', '✅', '🙌', '😂', '🤔', '💡', '⚡', '👏', '💯', '🙏', '✨',
];

export interface UploadedFileItem {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export function MessageComposer({
  placeholder,
  channelId,
  conversationId,
  parentMessageId,
  onSent,
  onEditLast,
}: {
  placeholder: string;
  channelId?: string;
  conversationId?: string;
  parentMessageId?: string;
  onSent?: () => void;
  onEditLast?: () => void;
}) {
  const { toast } = useToast();
  const outletCtx = useOutletContext<{
    members?: Array<{ userId: string; user: { id: string; fullName: string; email: string } }>;
    userGroups?: Array<{ id: string; name: string; handle: string }>;
  } | null>();
  const [content, setContent] = useState('');
  const [attachments, setAttachments] = useState<UploadedFileItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showMentions, setShowMentions] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  // Autosave draft for channel/DM root composer
  useEffect(() => {
    if (parentMessageId) return;
    const t = window.setTimeout(() => {
      if (channelId || conversationId) {
        void apiRequest('/messages/drafts/save', {
          method: 'PUT',
          body: JSON.stringify({ channelId: channelId ?? null, conversationId: conversationId ?? null, content }),
        }).catch(() => {});
      }
    }, 900);
    return () => window.clearTimeout(t);
  }, [content, channelId, conversationId, parentMessageId]);

  function emitTyping(active: boolean) {
    const sock = getSocket();
    if (!sock || (!channelId && !conversationId)) return;
    sock.emit(active ? SOCKET_EVENTS.TYPING_START : SOCKET_EVENTS.TYPING_STOP, {
      channelId,
      conversationId,
    });
  }

  function wrapSelection(prefix: string, suffix = prefix) {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end) || 'text';
    const next = content.slice(0, start) + prefix + selected + suffix + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  }

  async function uploadFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      if (channelId) fd.append('channelId', channelId);
      for (const f of files) fd.append('files', f);
      const uploaded = await apiRequest<UploadedFileItem[]>('/files/upload', {
        method: 'POST',
        body: fd,
      });
      setAttachments((prev) => [...prev, ...uploaded]);
      toast(`Uploaded ${uploaded.length} file(s)`, 'success');
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'File upload failed', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function toggleVoiceRecording() {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
        await uploadFiles([file]);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
    } catch {
      toast('Microphone access denied or unavailable', 'error');
    }
  }

  async function handleSend() {
    if (!content.trim() && attachments.length === 0) return;
    setSending(true);
    emitTyping(false);
    try {
      await apiRequest('/messages', {
        method: 'POST',
        body: JSON.stringify({
          channelId,
          conversationId,
          parentMessageId,
          content: content.trim() || '(attachment)',
          attachments: attachments.map((a) => a.id),
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
          clientMutationId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        }),
      });
      if (scheduledFor) {
        toast('Message scheduled', 'success');
      }
      setContent('');
      setAttachments([]);
      setScheduledFor('');
      setShowSchedule(false);
      onSent?.();
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Failed to send message', 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xs"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length > 0) void uploadFiles(e.dataTransfer.files);
      }}
    >
      {/* Formatting toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1 px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 text-slate-500">
        <div className="flex flex-wrap items-center gap-0.5">
          <button type="button" onClick={() => wrapSelection('**')} title="Bold" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('_')} title="Italic" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('__')} title="Underline" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Underline className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('~~')} title="Strikethrough" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Strikethrough className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('`')} title="Inline code" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Code className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('\n```\n', '\n```')} title="Code block" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <FileCode2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('\n- ', '')} title="Bulleted list" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <List className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('\n1. ', '')} title="Numbered list" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('\n> ', '')} title="Blockquote" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Quote className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => wrapSelection('[', '](https://)')} title="Hyperlink" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Link2 className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
            showPreview ? 'bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Eye className="h-3 w-3" /> {showPreview ? 'Edit' : 'Preview'}
        </button>
      </div>

      {/* Textarea or Preview */}
      {showPreview ? (
        <div className="min-h-[60px] px-3.5 py-2.5 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
          {content || <span className="text-slate-400 italic">Nothing to preview yet...</span>}
        </div>
      ) : (
      <textarea
        ref={textareaRef}
        rows={2}
        value={content}
        placeholder={placeholder}
        onChange={(e) => {
          setContent(e.target.value);
          emitTyping(true);
          if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
          typingTimerRef.current = window.setTimeout(() => emitTyping(false), 1800);
        }}
        onPaste={(e) => {
          const files = e.clipboardData?.files;
          if (files && files.length > 0) {
            e.preventDefault();
            void uploadFiles(files);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void handleSend();
          } else if (e.key === 'ArrowUp' && !content.trim() && onEditLast) {
            e.preventDefault();
            onEditLast();
          }
        }}
        className="w-full px-3.5 py-2.5 text-sm bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none resize-none"
      />
      )}

      {/* Attachments preview */}
      {attachments.length > 0 && (
        <div className="px-3 pb-2 flex flex-wrap gap-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300"
            >
              <FileText className="h-3.5 w-3.5 text-brand-500" />
              <span className="max-w-[160px] truncate">{att.originalName}</span>
              <button
                type="button"
                aria-label={`Remove ${att.originalName}`}
                onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                className="text-slate-400 hover:text-rose-500"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {showSchedule && (
        <div className="px-3 pb-2 flex items-center gap-2 text-xs">
          <span className="text-slate-500">Schedule for:</span>
          <input
            type="datetime-local"
            value={scheduledFor}
            onChange={(e) => setScheduledFor(e.target.value)}
            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-transparent text-xs"
          />
        </div>
      )}

      {/* Bottom action bar */}
      <div className="relative flex items-center justify-between px-3 py-2 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void uploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            title="Attach files"
            onClick={() => fileInputRef.current?.click()}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Paperclip className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Add emoji"
            onClick={() => setShowEmoji(!showEmoji)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Smile className="h-4 w-4" />
          </button>
          <button
            type="button"
            title={recording ? 'Stop voice recording' : 'Record voice message'}
            onClick={() => void toggleVoiceRecording()}
            className={`p-1.5 rounded-lg ${
              recording
                ? 'bg-rose-100 text-rose-600 animate-pulse'
                : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <button
            type="button"
            title="Mention teammate or @group"
            onClick={() => setShowMentions(!showMentions)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <AtSign className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Schedule message"
            onClick={() => setShowSchedule(!showSchedule)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Clock className="h-4 w-4" />
          </button>
          {uploading && <span className="text-xs text-brand-600 ml-2">Uploading...</span>}
        </div>

        <Button
          size="sm"
          loading={sending}
          disabled={!content.trim() && attachments.length === 0}
          onClick={() => void handleSend()}
        >
          <Send className="h-3.5 w-3.5" />
          {scheduledFor ? 'Schedule' : 'Send'}
        </Button>

        {showEmoji && (
          <div className="absolute bottom-12 left-2 z-30 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl grid grid-cols-8 gap-1">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  setContent((c) => c + em);
                  setShowEmoji(false);
                }}
                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-base"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {showMentions && (
          <div className="absolute bottom-12 left-10 z-30 w-64 max-h-56 overflow-y-auto p-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl space-y-0.5 text-xs">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase text-slate-400">
              Mention teammate or group
            </div>
            {(outletCtx?.members || []).map((m) => {
              const handle = m.user.fullName.split(' ')[0].toLowerCase();
              return (
                <button
                  key={m.userId}
                  type="button"
                  onClick={() => {
                    setContent((c) => `${c}${c && !c.endsWith(' ') ? ' ' : ''}@${handle} `);
                    setShowMentions(false);
                    textareaRef.current?.focus();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                >
                  <span className="font-medium">{m.user.fullName}</span>
                  <span className="text-brand-600">@{handle}</span>
                </button>
              );
            })}
            {(outletCtx?.userGroups || []).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setContent((c) => `${c}${c && !c.endsWith(' ') ? ' ' : ''}@${g.handle} `);
                  setShowMentions(false);
                  textareaRef.current?.focus();
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
              >
                <span className="font-medium">{g.name}</span>
                <span className="text-purple-600">@{g.handle}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setContent((c) => `${c}${c && !c.endsWith(' ') ? ' ' : ''}@channel `);
                setShowMentions(false);
                textareaRef.current?.focus();
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
            >
              <span className="font-medium">Everyone in channel</span>
              <span className="text-amber-600">@channel</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
