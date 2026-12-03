import { Router } from 'express';
import { z } from 'zod';
import { createWorkflowSchema, PERMISSIONS, SUBSCRIPTION_PLANS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { dispatchWorkflowEvent } from '../services/workflow.service.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const workflowsRouter = Router();
workflowsRouter.use(requireAuth);

workflowsRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const workflows = await prisma.workflow.findMany({
        where: { workspaceId: req.workspace!.id },
        include: {
          triggers: true,
          actions: { orderBy: { sortOrder: 'asc' } },
          executions: { orderBy: { startedAt: 'desc' }, take: 10 },
          createdBy: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, workflows);
    } catch (err) {
      next(err);
    }
  }
);

workflowsRouter.post(
  '/',
  requireWorkspace(PERMISSIONS.WORKFLOWS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createWorkflowSchema.parse(req.body);

      const [sub, wfCount] = await Promise.all([
        prisma.subscription.findUnique({ where: { workspaceId: req.workspace!.id } }),
        prisma.workflow.count({ where: { workspaceId: req.workspace!.id } }),
      ]);
      const plan =
        SUBSCRIPTION_PLANS[(sub?.planId as keyof typeof SUBSCRIPTION_PLANS) || 'free'] ||
        SUBSCRIPTION_PLANS.free;
      if (plan.maxWorkflows !== -1 && wfCount >= plan.maxWorkflows) {
        throw new AppError(
          403,
          'WORKFLOW_LIMIT_REACHED',
          `Current plan allows up to ${plan.maxWorkflows} workflows`
        );
      }

      const workflow = await prisma.workflow.create({
        data: {
          workspaceId: req.workspace!.id,
          createdById: req.user!.id,
          name: body.name,
          description: body.description,
          isActive: body.isActive,
          conditionsJson: JSON.stringify(body.conditions),
          triggers: {
            create: {
              triggerType: body.triggerType,
              configJson: JSON.stringify(body.triggerConfig),
            },
          },
          actions: {
            create: body.actions.map((a) => ({
              actionType: a.type,
              configJson: JSON.stringify(a.config),
              sortOrder: a.order,
            })),
          },
        },
        include: { triggers: true, actions: true },
      });

      sendSuccess(res, workflow, 201);
    } catch (err) {
      next(err);
    }
  }
);

workflowsRouter.patch(
  '/:workflowId',
  requireWorkspace(PERMISSIONS.WORKFLOWS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          name: z.string().min(2).max(120).optional(),
          description: z.string().max(500).optional(),
          isActive: z.boolean().optional(),
        })
        .parse(req.body);

      const updated = await prisma.workflow.update({
        where: { id: p(req.params.workflowId) },
        data: body,
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

workflowsRouter.post(
  '/:workflowId/test',
  requireWorkspace(PERMISSIONS.WORKFLOWS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const wf = await prisma.workflow.findFirst({
        where: { id: p(req.params.workflowId), workspaceId: req.workspace!.id },
        include: { triggers: true },
      });
      if (!wf) throw new AppError(404, 'WORKFLOW_NOT_FOUND', 'Workflow not found');

      const triggerType = wf.triggers[0]?.triggerType || 'form_submitted';
      await dispatchWorkflowEvent({
        workspaceId: req.workspace!.id,
        triggerType,
        payload: { ...(req.body?.payload || {}), testRun: true, triggeredBy: req.user!.id },
      });

      const latestExecution = await prisma.workflowExecution.findFirst({
        where: { workflowId: wf.id },
        orderBy: { startedAt: 'desc' },
      });
      sendSuccess(res, latestExecution);
    } catch (err) {
      next(err);
    }
  }
);

workflowsRouter.delete(
  '/:workflowId',
  requireWorkspace(PERMISSIONS.WORKFLOWS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.workflow.deleteMany({
        where: { id: p(req.params.workflowId), workspaceId: req.workspace!.id },
      });
      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  }
);
