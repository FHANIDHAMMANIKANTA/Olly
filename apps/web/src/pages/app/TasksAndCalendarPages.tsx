import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  CheckSquare,
  Plus,
  LayoutGrid,
  List,
  Calendar as CalendarIcon,
  GanttChart,
  FolderKanban,
} from 'lucide-react';
import { TASK_PRIORITIES, TASK_STATUSES } from '@olly/shared';
import { apiRequest } from '@/lib/api';
import { Avatar, Badge, Button, Card, EmptyState, Input, Modal, useToast } from '@/components/ui/Primitives';

interface TaskItem {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate?: string | null;
  assignee?: { id: string; fullName: string } | null;
  project?: { id: string; name: string } | null;
  comments: Array<{ id: string; content: string; author: { fullName: string } }>;
}

interface ProjectItem {
  id: string;
  name: string;
  description: string;
  status: string;
  priority: string;
  deadline?: string | null;
  _count: { tasks: number };
}

export function TasksPage({ initialView = 'kanban' }: { initialView?: 'list' | 'kanban' | 'calendar' | 'timeline' }) {
  const { toast } = useToast();
  const { members } = useOutletContext<{
    members: Array<{ userId: string; user: { id: string; fullName: string } }>;
  }>();

  const [view, setView] = useState<'list' | 'kanban' | 'calendar' | 'timeline'>(initialView);
  const [filter, setFilter] = useState<'all' | 'mine' | 'assigned' | 'completed' | 'overdue'>('all');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [showCreateTask, setShowCreateTask] = useState(false);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [commentText, setCommentText] = useState('');

  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    priority: 'medium',
    projectId: '',
    assigneeId: '',
    dueDate: '',
  });
  const [projectForm, setProjectForm] = useState({ name: '', description: '', priority: 'medium' });

  async function loadData() {
    const qs = filter === 'all' ? '' : `?filter=${filter}`;
    const [tks, projs] = await Promise.all([
      apiRequest<TaskItem[]>(`/tasks${qs}`),
      apiRequest<ProjectItem[]>('/projects'),
    ]);
    setTasks(tks);
    setProjects(projs);
  }

  useEffect(() => {
    void loadData();
  }, [filter]);

  async function updateStatus(taskId: string, status: string) {
    await apiRequest(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    toast(`Task moved to ${status.replace('_', ' ')}`, 'success');
    void loadData();
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Tasks & Projects</h1>
          <p className="text-sm text-slate-500">To-do → In Progress → In Review → Completed</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setShowCreateProject(true)}>
            <FolderKanban className="h-4 w-4" /> New Project
          </Button>
          <Button size="sm" onClick={() => setShowCreateTask(true)}>
            <Plus className="h-4 w-4" /> New Task
          </Button>
        </div>
      </div>

      {/* Projects Strip */}
      {projects.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {projects.map((p) => (
            <Card key={p.id} className="p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm truncate">{p.name}</span>
                <Badge variant="brand">{p.status}</Badge>
              </div>
              <p className="text-xs text-slate-500 mt-1 line-clamp-1">{p.description}</p>
              <div className="text-[11px] text-slate-400 mt-2">{p._count.tasks} tasks</div>
            </Card>
          ))}
        </div>
      )}

      {/* View & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All'],
              ['mine', 'My Tasks'],
              ['assigned', 'Assigned to Me'],
              ['overdue', 'Overdue'],
              ['completed', 'Completed'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                filter === k ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
          {(
            [
              ['kanban', <LayoutGrid className="h-3.5 w-3.5" />, 'Board'],
              ['list', <List className="h-3.5 w-3.5" />, 'List'],
              ['calendar', <CalendarIcon className="h-3.5 w-3.5" />, 'Calendar'],
              ['timeline', <GanttChart className="h-3.5 w-3.5" />, 'Timeline'],
            ] as const
          ).map(([v, icon, label]) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium ${
                view === v ? 'bg-white dark:bg-slate-900 shadow-xs text-brand-600' : 'text-slate-500'
              }`}
            >
              {icon} {label}
            </button>
          ))}
        </div>
      </div>

      {tasks.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="h-6 w-6" />}
          title="No tasks match this filter"
          description="Create a task or convert any channel message into an actionable task."
        />
      ) : view === 'kanban' ? (
        <div className="grid md:grid-cols-4 gap-4">
          {TASK_STATUSES.map((st) => {
            const colTasks = tasks.filter((t) => t.status === st);
            return (
              <div key={st} className="rounded-xl bg-slate-100/80 dark:bg-slate-900 p-3 space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    {st.replace('_', ' ')}
                  </span>
                  <Badge>{colTasks.length}</Badge>
                </div>
                {colTasks.map((t) => (
                  <Card key={t.id} className="p-3 space-y-2">
                    <button
                      onClick={() => setSelectedTask(t)}
                      className="text-left font-semibold text-sm hover:text-brand-600 block w-full"
                    >
                      {t.title}
                    </button>
                    <div className="flex items-center justify-between text-xs">
                      <Badge
                        variant={
                          t.priority === 'urgent'
                            ? 'danger'
                            : t.priority === 'high'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {t.priority}
                      </Badge>
                      {t.assignee && <Avatar name={t.assignee.fullName} size="xs" />}
                    </div>
                    <select
                      aria-label={`Change status for ${t.title}`}
                      value={t.status}
                      onChange={(e) => void updateStatus(t.id, e.target.value)}
                      className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s} value={s}>{s.replace('_', ' ')}</option>
                      ))}
                    </select>
                  </Card>
                ))}
              </div>
            );
          })}
        </div>
      ) : view === 'list' ? (
        <Card className="divide-y divide-slate-200 dark:divide-slate-800">
          {tasks.map((t) => (
            <div key={t.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <button onClick={() => setSelectedTask(t)} className="font-semibold text-sm hover:text-brand-600">
                  {t.title}
                </button>
                <div className="text-xs text-slate-500">
                  {t.project?.name || 'General'} · {t.dueDate ? `Due ${new Date(t.dueDate).toLocaleDateString()}` : 'No due date'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{t.priority}</Badge>
                <select
                  value={t.status}
                  onChange={(e) => void updateStatus(t.id, e.target.value)}
                  className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                >
                  {TASK_STATUSES.map((s) => (
                    <option key={s} value={s}>{s.replace('_', ' ')}</option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {tasks.map((t) => (
            <Card key={t.id} className="p-4 space-y-2">
              <div className="text-xs font-semibold text-brand-600">
                {t.dueDate ? new Date(t.dueDate).toDateString() : 'Unscheduled'}
              </div>
              <div className="font-semibold text-sm">{t.title}</div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{t.status.replace('_', ' ')}</span>
                <span>{t.assignee?.fullName || 'Unassigned'}</span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Task Modal */}
      <Modal open={showCreateTask} onClose={() => setShowCreateTask(false)} title="Create Task">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiRequest('/tasks', {
              method: 'POST',
              body: JSON.stringify({
                ...taskForm,
                projectId: taskForm.projectId || null,
                assigneeId: taskForm.assigneeId || null,
                dueDate: taskForm.dueDate ? new Date(taskForm.dueDate).toISOString() : null,
              }),
            });
            setShowCreateTask(false);
            setTaskForm({ title: '', description: '', priority: 'medium', projectId: '', assigneeId: '', dueDate: '' });
            toast('Task created', 'success');
            void loadData();
          }}
          className="space-y-3"
        >
          <Input label="Title" required value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} />
          <Input label="Description" value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Priority</label>
              <select
                value={taskForm.priority}
                onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Assignee</label>
              <select
                value={taskForm.assigneeId}
                onChange={(e) => setTaskForm({ ...taskForm, assigneeId: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>{m.user.fullName}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Project</label>
              <select
                value={taskForm.projectId}
                onChange={(e) => setTaskForm({ ...taskForm, projectId: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <Input label="Due date" type="date" value={taskForm.dueDate} onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} />
          </div>
          <Button type="submit" className="w-full">Create Task</Button>
        </form>
      </Modal>

      {/* Create Project Modal */}
      <Modal open={showCreateProject} onClose={() => setShowCreateProject(false)} title="Create Project">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiRequest('/projects', { method: 'POST', body: JSON.stringify(projectForm) });
            setShowCreateProject(false);
            setProjectForm({ name: '', description: '', priority: 'medium' });
            toast('Project created', 'success');
            void loadData();
          }}
          className="space-y-4"
        >
          <Input label="Project name" required value={projectForm.name} onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })} />
          <Input label="Description" value={projectForm.description} onChange={(e) => setProjectForm({ ...projectForm, description: e.target.value })} />
          <Button type="submit" className="w-full">Create Project</Button>
        </form>
      </Modal>

      {/* Task Detail & Comments Modal */}
      <Modal open={Boolean(selectedTask)} onClose={() => setSelectedTask(null)} title={selectedTask?.title || 'Task'}>
        {selectedTask && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">{selectedTask.description || 'No description.'}</p>
            <div className="space-y-2">
              <div className="text-xs font-semibold">Comments ({selectedTask.comments.length})</div>
              {selectedTask.comments.map((c) => (
                <div key={c.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs">
                  <strong>{c.author.fullName}:</strong> {c.content}
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!commentText.trim()) return;
                await apiRequest(`/tasks/${selectedTask.id}/comments`, {
                  method: 'POST',
                  body: JSON.stringify({ content: commentText }),
                });
                setCommentText('');
                setSelectedTask(null);
                void loadData();
              }}
              className="flex gap-2"
            >
              <Input value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Add comment..." />
              <Button type="submit" size="sm">Post</Button>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
