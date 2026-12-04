import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env, getAllowedCorsOrigins } from './config/env.js';
import { errorHandler } from './middleware/error.js';
import { isEmailDeliveryConfigured } from './services/email.service.js';
import { adminRouter } from './routes/admin.routes.js';
import { aiRouter } from './routes/ai.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { billingRouter } from './routes/billing.routes.js';
import { canvasesRouter } from './routes/canvases.routes.js';
import { channelsRouter } from './routes/channels.routes.js';
import { conversationsRouter } from './routes/conversations.routes.js';
import { filesRouter } from './routes/files.routes.js';
import { integrationsRouter } from './routes/integrations.routes.js';
import { meetingsRouter } from './routes/meetings.routes.js';
import { messagesRouter } from './routes/messages.routes.js';
import { notificationsRouter } from './routes/notifications.routes.js';
import { projectsRouter } from './routes/projects.routes.js';
import { searchRouter } from './routes/search.routes.js';
import { usersRouter } from './routes/users.routes.js';
import { workflowsRouter } from './routes/workflows.routes.js';
import { workspaceRouterMounts } from './routes/workspace-mounts.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          mediaSrc: ["'self'", 'blob:', 'https:'],
          connectSrc: ["'self'", 'ws:', 'wss:', env.APP_URL, env.API_URL],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: getAllowedCorsOrigins(),
      credentials: true,
    })
  );

  app.use(cookieParser());

  // Stripe webhook requires raw body prior to json parser
  app.use('/api/billing/webhook', express.raw({ type: 'application/json' }));
  app.use(express.json({ limit: '5mb' }));

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      max: env.NODE_ENV === 'production' ? 600 : 3000,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' },
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      data: {
        status: 'ok',
        service: 'olly-api',
        emailConfigured: isEmailDeliveryConfigured(),
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.get('/api/docs/openapi.json', (_req, res) => {
    res.json({
      openapi: '3.0.3',
      info: {
        title: 'Olly Workplace Communication Platform API',
        version: '1.0.0',
      },
      paths: {
        '/api/health': { get: { summary: 'Health check' } },
        '/api/auth/register': { post: { summary: 'Register account and workspace' } },
        '/api/auth/login': { post: { summary: 'Login with email and password' } },
        '/api/workspaces': { get: { summary: 'List workspaces' }, post: { summary: 'Create workspace' } },
        '/api/channels': { get: { summary: 'List channels' }, post: { summary: 'Create channel' } },
        '/api/messages': { get: { summary: 'List messages' }, post: { summary: 'Send message' } },
        '/api/conversations': { get: { summary: 'List DMs' }, post: { summary: 'Create DM or group' } },
        '/api/files/upload': { post: { summary: 'Upload files' } },
        '/api/search': { get: { summary: 'Global workspace search' } },
        '/api/notifications': { get: { summary: 'List notifications' } },
        '/api/meetings': { get: { summary: 'List meetings/huddles' }, post: { summary: 'Create meeting/huddle' } },
        '/api/canvases': { get: { summary: 'List canvases' }, post: { summary: 'Create canvas' } },
        '/api/tasks': { get: { summary: 'List tasks' }, post: { summary: 'Create task' } },
        '/api/projects': { get: { summary: 'List projects' }, post: { summary: 'Create project' } },
        '/api/workflows': { get: { summary: 'List workflows' }, post: { summary: 'Create workflow' } },
        '/api/integrations': { get: { summary: 'List integrations' } },
        '/api/ai/assist': { post: { summary: 'Run AI workspace assistant' } },
        '/api/admin/overview': { get: { summary: 'Admin dashboard overview' } },
        '/api/billing': { get: { summary: 'Billing and subscription status' } },
      },
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/workspaces', workspaceRouterMounts);
  app.use('/api/channels', channelsRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/conversations', conversationsRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/search', searchRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/meetings', meetingsRouter);
  app.use('/api/canvases', canvasesRouter);
  app.use('/api', projectsRouter);
  app.use('/api/workflows', workflowsRouter);
  app.use('/api/integrations', integrationsRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/billing', billingRouter);

  app.use(errorHandler);
  return app;
}
