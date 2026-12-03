import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '@olly/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { encryptSecret } from '../utils/crypto.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const integrationsRouter = Router();
integrationsRouter.use(requireAuth);

const CATALOG = [
  {
    provider: 'webhook',
    name: 'Custom Webhooks',
    category: 'Developer Tools',
    description: 'Send signed real-time HTTP POST payloads to external services and automation tools (Zapier, n8n, custom servers).',
    requiredEnv: [] as string[],
    available: true,
  },
  {
    provider: 'github',
    name: 'GitHub',
    category: 'Developer Tools',
    description: 'Link PRs, commits, and issue alerts directly into Olly channels.',
    requiredEnv: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    available: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
  },
  {
    provider: 'gitlab',
    name: 'GitLab',
    category: 'Developer Tools',
    description: 'Receive merge request and pipeline updates in team channels.',
    requiredEnv: ['GITLAB_CLIENT_ID', 'GITLAB_CLIENT_SECRET'],
    available: Boolean(env.GITLAB_CLIENT_ID && env.GITLAB_CLIENT_SECRET),
  },
  {
    provider: 'jira',
    name: 'Jira',
    category: 'Project Management',
    description: 'Sync Jira sprint issues with Olly tasks and channel updates.',
    requiredEnv: ['JIRA_CLIENT_ID', 'JIRA_CLIENT_SECRET'],
    available: Boolean(env.JIRA_CLIENT_ID && env.JIRA_CLIENT_SECRET),
  },
  {
    provider: 'google_drive',
    name: 'Google Drive & Calendar',
    category: 'Productivity',
    description: 'Share Drive files and sync Google Calendar meeting reminders.',
    requiredEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    available: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  },
  {
    provider: 'microsoft_teams',
    name: 'Microsoft Outlook & Teams',
    category: 'Productivity',
    description: 'Connect Outlook calendar and Microsoft Teams bridges.',
    requiredEnv: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'],
    available: Boolean(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET),
  },
  {
    provider: 'notion',
    name: 'Notion',
    category: 'Documentation',
    description: 'Embed and search Notion workspace pages inside Olly.',
    requiredEnv: ['NOTION_CLIENT_ID', 'NOTION_CLIENT_SECRET'],
    available: Boolean(env.NOTION_CLIENT_ID && env.NOTION_CLIENT_SECRET),
  },
  {
    provider: 'figma',
    name: 'Figma',
    category: 'Design',
    description: 'Receive Figma design comment notifications in design channels.',
    requiredEnv: ['FIGMA_CLIENT_ID', 'FIGMA_CLIENT_SECRET'],
    available: Boolean(env.FIGMA_CLIENT_ID && env.FIGMA_CLIENT_SECRET),
  },
  {
    provider: 'trello',
    name: 'Trello',
    category: 'Project Management',
    description: 'Mirror Trello card updates into Olly project boards.',
    requiredEnv: ['TRELLO_API_KEY', 'TRELLO_API_SECRET'],
    available: false,
  },
  {
    provider: 'salesforce',
    name: 'Salesforce',
    category: 'CRM',
    description: 'Post deal-won alerts and account summaries into sales channels.',
    requiredEnv: ['SALESFORCE_CLIENT_ID', 'SALESFORCE_CLIENT_SECRET'],
    available: false,
  },
  {
    provider: 'hubspot',
    name: 'HubSpot',
    category: 'CRM',
    description: 'Sync HubSpot customer tickets and pipeline updates.',
    requiredEnv: ['HUBSPOT_CLIENT_ID', 'HUBSPOT_CLIENT_SECRET'],
    available: false,
  },
  {
    provider: 'zoom',
    name: 'Zoom / Google Meet',
    category: 'Meetings',
    description: 'Start external Zoom or Meet calls alongside native Olly WebRTC huddles.',
    requiredEnv: ['ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET'],
    available: false,
  },
  {
    provider: 'zapier_n8n',
    name: 'Zapier / n8n',
    category: 'Automation',
    description: 'Connect thousands of apps via signed Olly webhooks.',
    requiredEnv: [] as string[],
    available: true,
  },
];

integrationsRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const installed = await prisma.integration.findMany({
        where: { workspaceId: req.workspace!.id },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, { catalog: CATALOG, installed });
    } catch (err) {
      next(err);
    }
  }
);

integrationsRouter.post(
  '/install',
  requireWorkspace(PERMISSIONS.INTEGRATIONS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          provider: z.string(),
          name: z.string().min(2).max(100),
          config: z.record(z.unknown()).optional().default({}),
          accessToken: z.string().optional(),
        })
        .parse(req.body);

      const catalogEntry = CATALOG.find((c) => c.provider === body.provider);
      if (!catalogEntry) {
        throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Unsupported integration provider');
      }

      if (!catalogEntry.available && !body.accessToken) {
        throw new AppError(
          400,
          'PROVIDER_UNCONFIGURED',
          `${catalogEntry.name} requires server OAuth credentials (${catalogEntry.requiredEnv.join(', ')}) which are not configured in this environment.`
        );
      }

      const integration = await prisma.integration.upsert({
        where: {
          workspaceId_provider_name: {
            workspaceId: req.workspace!.id,
            provider: body.provider,
            name: body.name,
          },
        },
        update: {
          status: 'connected',
          configJson: JSON.stringify(body.config),
          lastSyncAt: new Date(),
        },
        create: {
          workspaceId: req.workspace!.id,
          provider: body.provider,
          name: body.name,
          status: 'connected',
          configJson: JSON.stringify(body.config),
          installedBy: req.user!.id,
          lastSyncAt: new Date(),
        },
      });

      if (body.accessToken) {
        await prisma.integrationCredential.create({
          data: {
            integrationId: integration.id,
            encryptedAccess: encryptSecret(body.accessToken),
          },
        });
      }

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'integration.installed',
        targetType: 'integration',
        targetId: integration.id,
        details: { provider: body.provider, name: body.name },
      });

      sendSuccess(res, integration, 201);
    } catch (err) {
      next(err);
    }
  }
);

integrationsRouter.post(
  '/:integrationId/test-webhook',
  requireWorkspace(PERMISSIONS.INTEGRATIONS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const integration = await prisma.integration.findFirst({
        where: { id: p(req.params.integrationId), workspaceId: req.workspace!.id },
      });
      if (!integration) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration not found');

      const cfg = JSON.parse(integration.configJson || '{}') as {
        webhookUrl?: string;
        secret?: string;
      };
      if (!cfg.webhookUrl) {
        throw new AppError(400, 'NO_WEBHOOK_URL', 'No webhookUrl configured for this integration');
      }

      const payload = JSON.stringify({
        event: 'olly.webhook.test',
        workspaceId: req.workspace!.id,
        integrationId: integration.id,
        timestamp: new Date().toISOString(),
      });
      const sig = cfg.secret
        ? crypto.createHmac('sha256', cfg.secret).update(payload).digest('hex')
        : '';

      const response = await fetch(cfg.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sig ? { 'X-Olly-Signature': `sha256=${sig}` } : {}),
        },
        body: payload,
      });

      await prisma.integration.update({
        where: { id: integration.id },
        data: { lastSyncAt: new Date() },
      });

      sendSuccess(res, { delivered: response.ok, statusCode: response.status });
    } catch (err) {
      next(err);
    }
  }
);

integrationsRouter.delete(
  '/:integrationId',
  requireWorkspace(PERMISSIONS.INTEGRATIONS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.integration.deleteMany({
        where: { id: p(req.params.integrationId), workspaceId: req.workspace!.id },
      });
      sendSuccess(res, { disconnected: true });
    } catch (err) {
      next(err);
    }
  }
);
