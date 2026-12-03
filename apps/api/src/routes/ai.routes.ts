import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { runWorkspaceAiAssistant } from '../services/ai.service.js';
import { AppError, sendSuccess } from '../utils/response.js';

export const aiRouter = Router();
aiRouter.use(requireAuth);

aiRouter.post(
  '/assist',
  requireWorkspace(PERMISSIONS.AI_USE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const workspace = await prisma.workspace.findUnique({
        where: { id: req.workspace!.id },
        select: { securityPolicyJson: true },
      });
      const policy = JSON.parse(workspace?.securityPolicyJson || '{}') as { aiEnabled?: boolean };
      if (policy.aiEnabled === false) {
        throw new AppError(403, 'AI_DISABLED', 'Workspace administrator has disabled AI features');
      }

      const body = z
        .object({
          action: z.enum([
            'summarize_channel',
            'summarize_thread',
            'extract_actions',
            'ask',
            'draft_reply',
            'translate',
          ]),
          query: z.string().max(2000).optional(),
          channelId: z.string().optional(),
          messageId: z.string().optional(),
          targetLanguage: z.string().max(40).optional(),
        })
        .parse(req.body);

      const result = await runWorkspaceAiAssistant({
        workspaceId: req.workspace!.id,
        userId: req.user!.id,
        ...body,
      });

      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);
