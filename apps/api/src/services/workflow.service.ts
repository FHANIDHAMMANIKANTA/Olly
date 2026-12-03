import { SOCKET_EVENTS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import { emitToRoom } from './realtime.js';
import { createNotification } from './notification.service.js';
import { sendTransactionalEmail } from './email.service.js';

const MAX_EXECUTION_DEPTH = 2;

export async function dispatchWorkflowEvent(params: {
  workspaceId: string;
  triggerType: string;
  payload: Record<string, unknown>;
  depth?: number;
}): Promise<void> {
  const depth = params.depth ?? 0;
  if (depth >= MAX_EXECUTION_DEPTH) {
    return; // Loop prevention guard
  }

  const workflows = await prisma.workflow.findMany({
    where: {
      workspaceId: params.workspaceId,
      isActive: true,
      triggers: { some: { triggerType: params.triggerType } },
    },
    include: {
      triggers: true,
      actions: { orderBy: { sortOrder: 'asc' } },
    },
  });

  for (const wf of workflows) {
    const logs: string[] = [];
    let status: 'success' | 'failed' | 'skipped' = 'success';
    let errorMessage: string | null = null;

    try {
      // Evaluate trigger config (e.g., keyword matching or channelId filter)
      const trigger = wf.triggers.find((t) => t.triggerType === params.triggerType);
      const tConfig = JSON.parse(trigger?.configJson || '{}') as Record<string, unknown>;

      if (tConfig.channelId && params.payload.channelId && tConfig.channelId !== params.payload.channelId) {
        continue;
      }

      if (tConfig.keyword) {
        const text = String(params.payload.content || '').toLowerCase();
        if (!text.includes(String(tConfig.keyword).toLowerCase())) {
          continue;
        }
      }

      // Evaluate conditions
      const conditions = JSON.parse(wf.conditionsJson || '[]') as Array<{
        field: string;
        operator: string;
        value: string;
      }>;
      let conditionsMet = true;
      for (const cond of conditions) {
        const actual = String(params.payload[cond.field] ?? '').toLowerCase();
        const expected = String(cond.value ?? '').toLowerCase();
        if (cond.operator === 'contains' && !actual.includes(expected)) conditionsMet = false;
        if (cond.operator === 'equals' && actual !== expected) conditionsMet = false;
      }

      if (!conditionsMet) {
        status = 'skipped';
        logs.push('Conditions not matched; execution skipped.');
      } else {
        for (const action of wf.actions) {
          const cfg = JSON.parse(action.configJson || '{}') as Record<string, unknown>;
          if (action.actionType === 'send_message' && cfg.channelId) {
            const msgText = String(cfg.message || 'Automated message from Olly workflow');
            const msg = await prisma.message.create({
              data: {
                workspaceId: params.workspaceId,
                channelId: String(cfg.channelId),
                senderId: wf.createdById,
                content: msgText,
                metadataJson: JSON.stringify({ workflowId: wf.id }),
              },
              include: {
                sender: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
              },
            });
            emitToRoom(`channel:${cfg.channelId}`, SOCKET_EVENTS.MESSAGE_NEW, msg);
            logs.push(`Sent message to channel ${cfg.channelId}`);
          } else if (action.actionType === 'create_task') {
            const task = await prisma.task.create({
              data: {
                workspaceId: params.workspaceId,
                creatorId: wf.createdById,
                channelId: cfg.channelId ? String(cfg.channelId) : null,
                assigneeId: cfg.assigneeId ? String(cfg.assigneeId) : null,
                title: String(cfg.title || `Follow-up: ${wf.name}`),
                description: String(cfg.description || `Triggered by ${params.triggerType}`),
                priority: String(cfg.priority || 'medium'),
                status: 'todo',
              },
            });
            emitToRoom(`workspace:${params.workspaceId}`, SOCKET_EVENTS.TASK_UPDATED, task);
            logs.push(`Created task "${task.title}" (${task.id})`);
          } else if (action.actionType === 'send_notification' && cfg.userId) {
            await createNotification({
              workspaceId: params.workspaceId,
              userId: String(cfg.userId),
              type: 'workflow',
              title: String(cfg.title || `Workflow: ${wf.name}`),
              body: String(cfg.body || `Triggered by ${params.triggerType}`),
              entityType: 'workflow',
              entityId: wf.id,
            });
            logs.push(`Notified user ${cfg.userId}`);
          } else if (action.actionType === 'add_to_channel' && cfg.channelId && params.payload.userId) {
            await prisma.channelMember.upsert({
              where: {
                channelId_userId: {
                  channelId: String(cfg.channelId),
                  userId: String(params.payload.userId),
                },
              },
              update: {},
              create: {
                channelId: String(cfg.channelId),
                userId: String(params.payload.userId),
                role: 'member',
              },
            });
            logs.push(`Added user ${params.payload.userId} to channel ${cfg.channelId}`);
          } else if (action.actionType === 'update_task_status' && params.payload.taskId && cfg.status) {
            await prisma.task.update({
              where: { id: String(params.payload.taskId) },
              data: { status: String(cfg.status) },
            });
            logs.push(`Updated task ${params.payload.taskId} to ${cfg.status}`);
          } else if (action.actionType === 'send_email' && cfg.to) {
            await sendTransactionalEmail({
              to: String(cfg.to),
              subject: String(cfg.subject || `Olly Workflow: ${wf.name}`),
              text: String(cfg.body || 'Workflow executed'),
              html: `<p>${String(cfg.body || 'Workflow executed')}</p>`,
            });
            logs.push(`Dispatched email to ${cfg.to}`);
          } else if (action.actionType === 'send_webhook' && cfg.url) {
            const response = await fetch(String(cfg.url), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Olly-Workflow': wf.id },
              body: JSON.stringify({
                workflowId: wf.id,
                triggerType: params.triggerType,
                payload: params.payload,
                timestamp: new Date().toISOString(),
              }),
            });
            logs.push(`Webhook POST ${cfg.url} -> HTTP ${response.status}`);
          } else if (action.actionType === 'create_reminder') {
            await createNotification({
              workspaceId: params.workspaceId,
              userId: String(cfg.userId || wf.createdById),
              type: 'workflow',
              title: 'Reminder',
              body: String(cfg.text || `Reminder from ${wf.name}`),
            });
            logs.push('Created reminder notification');
          }
        }
      }
    } catch (err) {
      status = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Execution error';
      logs.push(`Error: ${errorMessage}`);
    }

    await prisma.workflowExecution.create({
      data: {
        workflowId: wf.id,
        status,
        triggerEvent: params.triggerType,
        payloadJson: JSON.stringify(params.payload),
        logsJson: JSON.stringify(logs),
        errorMessage,
        completedAt: new Date(),
      },
    });

    await prisma.workflow.update({
      where: { id: wf.id },
      data: { runCount: { increment: 1 }, lastRunAt: new Date() },
    });
  }
}
