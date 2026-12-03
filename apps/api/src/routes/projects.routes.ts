import { Router } from 'express';
import { z } from 'zod';
import {
  createProjectSchema,
  createTaskSchema,
  PERMISSIONS,
  SOCKET_EVENTS,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { createNotification } from '../services/notification.service.js';
import { emitToWorkspace } from '../services/realtime.js';
import { dispatchWorkflowEvent } from '../services/workflow.service.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

// Projects
projectsRouter.get(
  '/projects',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projects = await prisma.project.findMany({
        where: { workspaceId: req.workspace!.id, deletedAt: null },
        include: {
          owner: { select: { id: true, fullName: true, avatarUrl: true } },
          channel: { select: { id: true, name: true } },
          _count: { select: { tasks: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, projects);
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.post(
  '/projects',
  requireWorkspace(PERMISSIONS.PROJECTS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createProjectSchema.parse(req.body);
      const project = await prisma.project.create({
        data: {
          workspaceId: req.workspace!.id,
          ownerId: req.user!.id,
          name: body.name,
          description: body.description,
          status: body.status,
          priority: body.priority,
          deadline: body.deadline ? new Date(body.deadline) : null,
          channelId: body.channelId ?? null,
          memberIdsJson: JSON.stringify(body.memberIds),
        },
        include: {
          owner: { select: { id: true, fullName: true, avatarUrl: true } },
        },
      });
      sendSuccess(res, project, 201);
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.patch(
  '/projects/:projectId',
  requireWorkspace(PERMISSIONS.PROJECTS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          name: z.string().min(2).max(120).optional(),
          description: z.string().max(2000).optional(),
          status: z.enum(['planning', 'active', 'on_hold', 'completed']).optional(),
          priority: z.enum(TASK_PRIORITIES).optional(),
          deadline: z.string().datetime().optional().nullable(),
          milestonesJson: z.string().optional(),
        })
        .parse(req.body);

      const updated = await prisma.project.update({
        where: { id: p(req.params.projectId) },
        data: {
          ...body,
          ...(body.deadline !== undefined
            ? { deadline: body.deadline ? new Date(body.deadline) : null }
            : {}),
        },
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

// Tasks
projectsRouter.get(
  '/tasks',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const filter = req.query.filter as string | undefined; // mine | assigned | completed | overdue
      const projectId = req.query.projectId as string | undefined;
      const status = req.query.status as string | undefined;

      const tasks = await prisma.task.findMany({
        where: {
          workspaceId: req.workspace!.id,
          deletedAt: null,
          parentTaskId: null,
          ...(projectId ? { projectId } : {}),
          ...(status ? { status } : {}),
          ...(filter === 'mine' ? { OR: [{ assigneeId: req.user!.id }, { creatorId: req.user!.id }] } : {}),
          ...(filter === 'assigned' ? { assigneeId: req.user!.id } : {}),
          ...(filter === 'completed' ? { status: 'completed' } : {}),
          ...(filter === 'overdue'
            ? { dueDate: { lt: new Date() }, status: { not: 'completed' } }
            : {}),
        },
        include: {
          assignee: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
          creator: { select: { id: true, fullName: true, avatarUrl: true } },
          project: { select: { id: true, name: true } },
          channel: { select: { id: true, name: true } },
          subtasks: true,
          comments: {
            include: { author: { select: { id: true, fullName: true, avatarUrl: true } } },
            orderBy: { createdAt: 'asc' },
          },
          attachments: { include: { file: true } },
        },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      });

      sendSuccess(res, tasks);
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.post(
  '/tasks',
  requireWorkspace(PERMISSIONS.TASKS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createTaskSchema.parse(req.body);
      const task = await prisma.task.create({
        data: {
          workspaceId: req.workspace!.id,
          projectId: body.projectId ?? null,
          channelId: body.channelId ?? null,
          sourceMessageId: body.sourceMessageId ?? null,
          parentTaskId: body.parentTaskId ?? null,
          creatorId: req.user!.id,
          assigneeId: body.assigneeId ?? null,
          title: body.title,
          description: body.description,
          status: body.status,
          priority: body.priority,
          labelsJson: JSON.stringify(body.labels),
          dueDate: body.dueDate ? new Date(body.dueDate) : null,
        },
        include: {
          assignee: { select: { id: true, fullName: true, avatarUrl: true } },
          project: { select: { id: true, name: true } },
        },
      });

      if (task.assigneeId && task.assigneeId !== req.user!.id) {
        await createNotification({
          workspaceId: req.workspace!.id,
          userId: task.assigneeId,
          type: 'task',
          title: 'New task assigned to you',
          body: task.title,
          actorId: req.user!.id,
          entityType: 'task',
          entityId: task.id,
          linkUrl: '/app/tasks',
        });
      }

      emitToWorkspace(req.workspace!.id, SOCKET_EVENTS.TASK_UPDATED, task);
      await dispatchWorkflowEvent({
        workspaceId: req.workspace!.id,
        triggerType: 'task_created',
        payload: { taskId: task.id, title: task.title, priority: task.priority },
      });

      sendSuccess(res, task, 201);
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.patch(
  '/tasks/:taskId',
  requireWorkspace(PERMISSIONS.TASKS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          title: z.string().min(1).max(200).optional(),
          description: z.string().max(5000).optional(),
          status: z.enum(TASK_STATUSES).optional(),
          priority: z.enum(TASK_PRIORITIES).optional(),
          assigneeId: z.string().optional().nullable(),
          dueDate: z.string().datetime().optional().nullable(),
          labels: z.array(z.string()).optional(),
        })
        .parse(req.body);

      const existing = await prisma.task.findFirst({
        where: { id: p(req.params.taskId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!existing) throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');

      const completedAt =
        body.status === 'completed'
          ? new Date()
          : body.status
            ? null
            : existing.completedAt;

      const updated = await prisma.task.update({
        where: { id: existing.id },
        data: {
          ...(body.title ? { title: body.title } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.status ? { status: body.status, completedAt } : {}),
          ...(body.priority ? { priority: body.priority } : {}),
          ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
          ...(body.dueDate !== undefined
            ? { dueDate: body.dueDate ? new Date(body.dueDate) : null }
            : {}),
          ...(body.labels ? { labelsJson: JSON.stringify(body.labels) } : {}),
        },
        include: {
          assignee: { select: { id: true, fullName: true, avatarUrl: true } },
          project: { select: { id: true, name: true } },
        },
      });

      emitToWorkspace(req.workspace!.id, SOCKET_EVENTS.TASK_UPDATED, updated);

      if (body.status === 'completed' && existing.status !== 'completed') {
        await dispatchWorkflowEvent({
          workspaceId: req.workspace!.id,
          triggerType: 'task_completed',
          payload: { taskId: updated.id, title: updated.title },
        });
      }

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.post(
  '/tasks/:taskId/comments',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { content } = z.object({ content: z.string().min(1).max(2000) }).parse(req.body);
      const comment = await prisma.taskComment.create({
        data: {
          taskId: p(req.params.taskId),
          authorId: req.user!.id,
          content,
        },
        include: { author: { select: { id: true, fullName: true, avatarUrl: true } } },
      });
      sendSuccess(res, comment, 201);
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.delete(
  '/tasks/:taskId',
  requireWorkspace(PERMISSIONS.TASKS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.task.updateMany({
        where: { id: p(req.params.taskId), workspaceId: req.workspace!.id },
        data: { deletedAt: new Date() },
      });
      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  }
);
