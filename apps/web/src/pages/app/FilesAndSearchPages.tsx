import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Upload, Download, Trash2, FolderOpen, Search, FileText, Image, Film, Music } from 'lucide-react';
import { apiFetchRaw, apiRequest } from '@/lib/api';
import { Badge, Button, Card, EmptyState, Input, Skeleton, useToast } from '@/components/ui/Primitives';
import { useProfileModalStore } from '@/stores/profileModalStore';

interface FileItem {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  category: string;
  createdAt: string;
  uploader: { id: string; fullName: string };
  channel?: { id: string; name: string } | null;
}

export function FilesPage() {
  const { toast } = useToast();
  const [files, setFiles] = useState<FileItem[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);

  async function loadFiles() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category) qs.set('category', category);
      if (query) qs.set('q', query);
      const res = await apiRequest<{ files: FileItem[]; totalBytes: number }>(`/files?${qs.toString()}`);
      setFiles(res.files);
      setTotalBytes(res.totalBytes);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFiles();
  }, [category]);

  async function handleUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      for (const f of Array.from(fileList)) fd.append('files', f);
      await apiRequest('/files/upload', { method: 'POST', body: fd });
      toast('File(s) uploaded securely', 'success');
      void loadFiles();
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function download(f: FileItem) {
    const res = await apiFetchRaw(`/files/${f.id}/download`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.originalName;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Workspace Files</h1>
          <p className="text-sm text-slate-500">
            Total storage used: {(totalBytes / (1024 * 1024)).toFixed(2)} MB
          </p>
        </div>
        <label className="cursor-pointer">
          <input
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleUpload(e.target.files);
              e.target.value = '';
            }}
          />
          <span className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium">
            <Upload className="h-4 w-4" />
            {uploading ? 'Uploading...' : 'Upload Files'}
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1.5">
          {['', 'document', 'image', 'video', 'audio', 'archive'].map((cat) => (
            <button
              key={cat || 'all'}
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${
                category === cat
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {cat || 'All'}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadFiles();
          }}
          className="flex gap-2 ml-auto"
        >
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search filename..." />
          <Button type="submit" size="sm" variant="outline">Search</Button>
        </form>
      </div>

      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : files.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-6 w-6" />}
          title="No files found"
          description="Upload documents, images, audio, or archives to share with your team."
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {files.map((f) => (
            <Card key={f.id} className="p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-600 flex items-center justify-center shrink-0">
                  {f.category === 'image' ? (
                    <Image className="h-5 w-5" />
                  ) : f.category === 'video' ? (
                    <Film className="h-5 w-5" />
                  ) : f.category === 'audio' ? (
                    <Music className="h-5 w-5" />
                  ) : (
                    <FileText className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate" title={f.originalName}>{f.originalName}</div>
                  <div className="text-xs text-slate-500">
                    {Math.max(1, Math.round(f.sizeBytes / 1024))} KB · by {f.uploader.fullName}
                  </div>
                  <div className="mt-1 flex gap-1.5">
                    <Badge variant="neutral">{f.category}</Badge>
                    {f.channel && <Badge variant="brand">#{f.channel.name}</Badge>}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Button size="sm" variant="outline" onClick={() => void download(f)}>
                  <Download className="h-3.5 w-3.5" /> Download
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await apiRequest(`/files/${f.id}`, { method: 'DELETE' });
                    toast('File deleted', 'info');
                    void loadFiles();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function SearchPage() {
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [fileType, setFileType] = useState('');
  const [hasAttachments, setHasAttachments] = useState(false);
  const [hasLinks, setHasLinks] = useState(false);
  const [results, setResults] = useState<{
    messages: Array<{ id: string; content: string; sender: { fullName: string }; channel?: { id: string; name: string }; createdAt: string }>;
    files: Array<{ id: string; originalName: string; category: string }>;
    canvases: Array<{ id: string; title: string }>;
    channels: Array<{ id: string; name: string; description: string }>;
    users: Array<{ id: string; fullName: string; email: string; jobTitle?: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (fileType) qs.set('fileType', fileType);
      if (hasAttachments) qs.set('hasAttachments', 'true');
      if (hasLinks) qs.set('hasLinks', 'true');
      const res = await apiRequest<NonNullable<typeof results>>(`/search?${qs.toString()}`);
      setResults(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void runSearch();
  }, [params.get('q')]);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Global Search</h1>
        <p className="text-sm text-slate-500">Search across authorized messages, files, canvases, channels, and teammates.</p>
      </div>

      <Card className="p-4 space-y-3">
        <form onSubmit={runSearch} className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-[200px]">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages, files, people..." />
          </div>
          <select
            value={fileType}
            onChange={(e) => setFileType(e.target.value)}
            className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="">All file types</option>
            <option value="document">Documents</option>
            <option value="image">Images</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
          </select>
          <Button type="submit" loading={loading}>
            <Search className="h-4 w-4" /> Search
          </Button>
        </form>
        <div className="flex flex-wrap gap-4 text-xs">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={hasAttachments} onChange={(e) => setHasAttachments(e.target.checked)} />
            Has attachments
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={hasLinks} onChange={(e) => setHasLinks(e.target.checked)} />
            Has links
          </label>
        </div>
      </Card>

      {results && (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="p-5 space-y-3">
            <h2 className="font-semibold text-sm">Messages ({results.messages.length})</h2>
            {results.messages.length === 0 ? (
              <p className="text-xs text-slate-500">No matching messages.</p>
            ) : (
              results.messages.map((m) => (
                <Link
                  key={m.id}
                  to={m.channel ? `/app/channels/${m.channel.id}` : '/app/dm'}
                  className="block p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 text-xs"
                >
                  <div className="font-semibold">
                    {m.sender.fullName} {m.channel && <span className="text-brand-600">#{m.channel.name}</span>}
                  </div>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">{m.content}</p>
                </Link>
              ))
            )}
          </Card>

          <div className="space-y-4">
            <Card className="p-5 space-y-2">
              <h2 className="font-semibold text-sm">Files ({results.files.length})</h2>
              {results.files.map((f) => (
                <Link key={f.id} to="/app/files" className="block text-xs text-brand-600 hover:underline">
                  {f.originalName} ({f.category})
                </Link>
              ))}
            </Card>
            <Card className="p-5 space-y-2">
              <h2 className="font-semibold text-sm">Canvases ({results.canvases.length})</h2>
              {results.canvases.map((c) => (
                <Link key={c.id} to={`/app/canvases/${c.id}`} className="block text-xs text-brand-600 hover:underline">
                  {c.title}
                </Link>
              ))}
            </Card>
            <Card className="p-5 space-y-2">
              <h2 className="font-semibold text-sm">People ({results.users.length})</h2>
              {results.users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => useProfileModalStore.getState().openProfile(u.id)}
                  className="w-full text-left text-xs p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  <strong>{u.fullName}</strong> · <span className="text-slate-500">{u.email}</span>
                </button>
              ))}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
