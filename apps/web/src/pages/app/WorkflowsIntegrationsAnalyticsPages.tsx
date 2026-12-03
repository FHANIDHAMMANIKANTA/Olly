import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Workflow, Play, Plus, Blocks, BarChart3, Download, AlertTriangle, CheckCircle2, Trash2 } from 'lucide-react';
import { apiFetchRaw, apiRequest } from '@/lib/api';
import { Badge, Button, Card, EmptyState, Input, Modal, useToast } from '@/components/ui/Primitives';

interface WorkflowItem {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  runCount: number;
  lastRunAt?: string | null;
  triggers: Array<{ triggerType: string; configJson: string }>;
  actions: Array<{ actionType: string; configJson: string }>;
  executions: Array<{ id: string; status: string; triggerEvent: string; logsJson: string; startedAt: string }>;
}

export function WorkflowsPage() {
  const { toast } = useToast();
  const { channels } = useOutletContext<{ channels: Array<{ id: string; name: string }> }>();
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState('keyword_matched');
  const [keyword, setKeyword] = useState('urgent');
  const [channelId, setChannelId] = useState('');
  const [actionType, setActionType] = useState('create_task');
  const [actionParam, setActionParam] = useState('Follow up on triggered workflow');

  async function load() {
    const data = await apiRequest<WorkflowItem[]>('/workflows');
    setWorkflows(data);
  }

  useEffect(() => {
    void load();
  }, []);

  async function createWorkflow(e: React.FormEvent) {
    e.preventDefault();
    try {
      const actionConfig =
        actionType === 'send_message'
          ? { channelId: channelId || channels[0]?.id, message: actionParam }
          : actionType === 'send_webhook'
            ? { url: actionParam }
            : { title: actionParam, priority: 'high', channelId: channelId || undefined };

      await apiRequest('/workflows', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          triggerType,
          triggerConfig: {
            ...(triggerType === 'keyword_matched' ? { keyword } : {}),
            ...(channelId ? { channelId } : {}),
          },
          actions: [{ type: actionType, config: actionConfig, order: 0 }],
        }),
      });
      setShowCreate(false);
      setName('');
      setDescription('');
      toast('Workflow created', 'success');
      void load();
    } catch (err: unknown) {
      toast((err as { message?: string }).message || 'Failed to create workflow', 'error');
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Workflow Automation</h1>
          <p className="text-sm text-slate-500">Automate tasks, alerts, channel posts, and webhooks with execution logs.</p>
        </div>
        <Button onClick={() => setShowCreate(true)}>
          <Plus className="h-4 w-4" /> Create Workflow
        </Button>
      </div>

      {workflows.length === 0 ? (
        <EmptyState
          icon={<Workflow className="h-6 w-6" />}
          title="No workflows configured"
          description="Build trigger-condition-action automations to streamline team operations."
        />
      ) : (
        <div className="space-y-4">
          {workflows.map((wf) => (
            <Card key={wf.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-semibold text-base">{wf.name}</h2>
                    <Badge variant={wf.isActive ? 'success' : 'neutral'}>
                      {wf.isActive ? 'Active' : 'Paused'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{wf.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await apiRequest(`/workflows/${wf.id}/test`, {
                        method: 'POST',
                        body: JSON.stringify({ payload: { content: keyword || 'test' } }),
                      });
                      toast('Workflow test executed', 'success');
                      void load();
                    }}
                  >
                    <Play className="h-3.5 w-3.5" /> Test Run
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await apiRequest(`/workflows/${wf.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isActive: !wf.isActive }),
                      });
                      void load();
                    }}
                  >
                    {wf.isActive ? 'Pause' : 'Enable'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await apiRequest(`/workflows/${wf.id}`, { method: 'DELETE' });
                      void load();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="brand">Trigger: {wf.triggers[0]?.triggerType}</Badge>
                {wf.actions.map((a, i) => (
                  <Badge key={i} variant="neutral">Action: {a.actionType}</Badge>
                ))}
                <span className="text-slate-400 self-center">Runs: {wf.runCount}</span>
              </div>

              {wf.executions.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <div className="text-[11px] font-semibold uppercase text-slate-400">Recent Executions</div>
                  {wf.executions.slice(0, 3).map((ex) => (
                    <div key={ex.id} className="text-xs flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span>
                        <Badge variant={ex.status === 'success' ? 'success' : 'danger'} className="mr-2">
                          {ex.status}
                        </Badge>
                        {ex.triggerEvent} — {ex.logsJson}
                      </span>
                      <span className="text-slate-400">{new Date(ex.startedAt).toLocaleTimeString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create Workflow Automation">
        <form onSubmit={createWorkflow} className="space-y-4">
          <Input label="Workflow name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Urgent Escalation" />
          <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
          <div>
            <label className="block text-xs font-medium mb-1">Trigger</label>
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="keyword_matched">Message contains keyword</option>
              <option value="message_created">New channel message</option>
              <option value="member_joined">New member joined</option>
              <option value="task_created">New task created</option>
              <option value="task_completed">Task completed</option>
              <option value="file_uploaded">New file uploaded</option>
              <option value="form_submitted">Manual / Form trigger</option>
            </select>
          </div>
          {triggerType === 'keyword_matched' && (
            <Input label="Keyword" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Channel scope (optional)</label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="">All channels</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>#{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Action</label>
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="create_task">Create task</option>
              <option value="send_message">Send channel message</option>
              <option value="send_webhook">Send webhook POST</option>
              <option value="create_reminder">Create reminder</option>
            </select>
          </div>
          <Input
            label={actionType === 'send_webhook' ? 'Webhook URL' : 'Task title / Message text'}
            required
            value={actionParam}
            onChange={(e) => setActionParam(e.target.value)}
          />
          <Button type="submit" className="w-full">Save Workflow</Button>
        </form>
      </Modal>
    </div>
  );
}

export function IntegrationsPage() {
  const { toast } = useToast();
  const [catalog, setCatalog] = useState<Array<{
    provider: string;
    name: string;
    category: string;
    description: string;
    requiredEnv: string[];
    available: boolean;
  }>>([]);
  const [installed, setInstalled] = useState<Array<{
    id: string;
    provider: string;
    name: string;
    status: string;
    configJson: string;
    lastSyncAt?: string | null;
  }>>([]);
  const [query, setQuery] = useState('');
  const [webhookModal, setWebhookModal] = useState<string | null>(null);
  const [whName, setWhName] = useState('Production Webhook');
  const [whUrl, setWhUrl] = useState('');
  const [whSecret, setWhSecret] = useState('');

  async function load() {
    const res = await apiRequest<{ catalog: typeof catalog; installed: typeof installed }>('/integrations');
    setCatalog(res.catalog);
    setInstalled(res.installed);
  }

  useEffect(() => {
    void load();
  }, []);

  const filteredCatalog = catalog.filter(
    (c) =>
      c.name.toLowerCase().includes(query.toLowerCase()) ||
      c.category.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Apps & Integrations Marketplace</h1>
          <p className="text-sm text-slate-500">
            Connect signed webhooks immediately or configure OAuth environment credentials for third-party providers.
          </p>
        </div>
        <div className="w-64">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search integrations..." />
        </div>
      </div>

      {installed.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Installed Connections</h2>
          <div className="grid md:grid-cols-2 gap-4">
            {installed.map((inst) => (
              <Card key={inst.id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{inst.name}</span>
                    <Badge variant="success">{inst.status}</Badge>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">Provider: {inst.provider}</div>
                </div>
                <div className="flex gap-2">
                  {(inst.provider === 'webhook' || inst.provider === 'zapier_n8n') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        try {
                          const r = await apiRequest<{ delivered: boolean; statusCode: number }>(
                            `/integrations/${inst.id}/test-webhook`,
                            { method: 'POST' }
                          );
                          toast(`Webhook responded HTTP ${r.statusCode}`, r.delivered ? 'success' : 'error');
                        } catch (err: unknown) {
                          toast((err as { message?: string }).message || 'Webhook delivery failed', 'error');
                        }
                      }}
                    >
                      Test
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      await apiRequest(`/integrations/${inst.id}`, { method: 'DELETE' });
                      toast('Integration disconnected', 'info');
                      void load();
                    }}
                  >
                    Disconnect
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredCatalog.map((item) => (
          <Card key={item.provider} className="p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <Badge variant="neutral">{item.category}</Badge>
                {item.available ? (
                  <Badge variant="success"><CheckCircle2 className="h-3 w-3 mr-1" /> Ready</Badge>
                ) : (
                  <Badge variant="warning"><AlertTriangle className="h-3 w-3 mr-1" /> Unavailable</Badge>
                )}
              </div>
              <h3 className="font-semibold text-base mt-3 flex items-center gap-2">
                <Blocks className="h-4 w-4 text-brand-500" /> {item.name}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">{item.description}</p>
              {!item.available && item.requiredEnv.length > 0 && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-2">
                  Requires env: <code>{item.requiredEnv.join(', ')}</code>
                </p>
              )}
            </div>
            <Button
              size="sm"
              variant={item.available ? 'primary' : 'outline'}
              disabled={!item.available}
              onClick={() => setWebhookModal(item.provider)}
            >
              {item.available ? 'Configure & Install' : 'Credentials Not Configured'}
            </Button>
          </Card>
        ))}
      </div>

      <Modal open={Boolean(webhookModal)} onClose={() => setWebhookModal(null)} title="Install Integration">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiRequest('/integrations/install', {
                method: 'POST',
                body: JSON.stringify({
                  provider: webhookModal,
                  name: whName,
                  config: { webhookUrl: whUrl, secret: whSecret },
                }),
              });
              setWebhookModal(null);
              toast('Integration connected', 'success');
              void load();
            } catch (err: unknown) {
              toast((err as { message?: string }).message || 'Failed to install integration', 'error');
            }
          }}
          className="space-y-4"
        >
          <Input label="Connection name" required value={whName} onChange={(e) => setWhName(e.target.value)} />
          <Input label="Target Webhook / Callback URL" type="url" required value={whUrl} onChange={(e) => setWhUrl(e.target.value)} placeholder="https://example.com/webhook" />
          <Input label="HMAC Signing Secret (optional)" value={whSecret} onChange={(e) => setWhSecret(e.target.value)} />
          <Button type="submit" className="w-full">Connect Integration</Button>
        </form>
      </Modal>
    </div>
  );
}

export function AnalyticsPage() {
  const [data, setData] = useState<{
    dailyActiveUsers: number;
    messagesByDay: Array<{ date: string; count: number }>;
    topChannels: Array<{ id: string; name: string; messages: number; members: number }>;
    filesByCategory: Array<{ category: string; count: number; bytes: number }>;
    meetingCount: number;
    tasksByStatus: Array<{ status: string; count: number }>;
  } | null>(null);

  useEffect(() => {
    void apiRequest<NonNullable<typeof data>>('/admin/analytics').then(setData);
  }, []);

  async function downloadCsv() {
    const res = await apiFetchRaw('/admin/analytics/export.csv');
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'olly-analytics.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-brand-500" /> Workspace Analytics
          </h1>
          <p className="text-sm text-slate-500">Engagement, channel velocity, storage, and task completion.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void downloadCsv()}>
          <Download className="h-4 w-4" /> Export CSV
        </Button>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card className="p-4">
              <div className="text-xs text-slate-500">Active Senders</div>
              <div className="text-2xl font-bold mt-1">{data.dailyActiveUsers}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500">Meetings & Huddles</div>
              <div className="text-2xl font-bold mt-1">{data.meetingCount}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500">Total Channels Tracked</div>
              <div className="text-2xl font-bold mt-1">{data.topChannels.length}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500">Completed Tasks</div>
              <div className="text-2xl font-bold mt-1">
                {data.tasksByStatus.find((t) => t.status === 'completed')?.count || 0}
              </div>
            </Card>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <Card className="p-5 space-y-4">
              <h2 className="font-semibold text-sm">Most Active Channels</h2>
              <div className="space-y-3">
                {data.topChannels.map((ch) => {
                  const max = Math.max(1, ...data.topChannels.map((c) => c.messages));
                  const pct = Math.round((ch.messages / max) * 100);
                  return (
                    <div key={ch.id} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-medium">#{ch.name}</span>
                        <span className="text-slate-500">{ch.messages} msgs · {ch.members} members</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-brand-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="p-5 space-y-4">
              <h2 className="font-semibold text-sm">Daily Message Volume</h2>
              {data.messagesByDay.length === 0 ? (
                <p className="text-xs text-slate-500">No message volume recorded yet.</p>
              ) : (
                <div className="flex items-end gap-2 h-40 pt-4">
                  {data.messagesByDay.map((d) => {
                    const max = Math.max(1, ...data.messagesByDay.map((x) => x.count));
                    const h = Math.max(12, Math.round((d.count / max) * 120));
                    return (
                      <div key={d.date} className="flex-1 flex flex-col items-center gap-1">
                        <span className="text-[10px] text-slate-500">{d.count}</span>
                        <div className="w-full max-w-[36px] rounded-t-md bg-brand-500" style={{ height: `${h}px` }} />
                        <span className="text-[10px] text-slate-400">{d.date.slice(5)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
