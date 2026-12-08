import { z } from 'zod';
import { CHANNEL_TYPES, PRESENCE_STATES, TASK_PRIORITIES, TASK_STATUSES } from './constants.js';

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    email: z.string().trim().email().toLowerCase(),
    password: passwordSchema,
    confirmPassword: z.string(),
    companyName: z.string().trim().min(2).max(100),
    workspaceName: z.string().trim().min(2).max(80),
    country: z.string().trim().min(2).max(80),
    companySize: z.string().trim().max(50).optional(),
    avatarUrl: z.string().max(600000).optional(),
    verifiedEmailToken: z.string().optional(),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the Terms and Conditions' }),
    }),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
  rememberMe: z.boolean().optional().default(false),
  mfaCode: z.string().trim().optional(),
});

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens')
    .optional(),
  description: z.string().max(500).optional(),
  industry: z.string().max(100).optional(),
  companySize: z.string().max(50).optional(),
  timezone: z.string().max(64).optional().default('UTC'),
  defaultLanguage: z.string().max(16).optional().default('en'),
});

export const createChannelSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .transform((v) => v.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-|-$/g, '')),
  description: z.string().max(500).optional().default(''),
  topic: z.string().max(250).optional().default(''),
  purpose: z.string().max(500).optional().default(''),
  type: z.enum(CHANNEL_TYPES).default('public'),
  isPrivate: z.boolean().optional().default(false),
  memberIds: z.array(z.string()).optional().default([]),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const sendMessageSchema = z.object({
  channelId: z.string().optional(),
  conversationId: z.string().optional(),
  parentMessageId: z.string().optional(),
  content: z.string().max(10000),
  contentHtml: z.string().max(20000).optional(),
  attachments: z.array(z.string()).optional().default([]),
  scheduledFor: z.string().datetime().optional().nullable(),
  clientMutationId: z.string().max(80).optional(),
});

export const presenceUpdateSchema = z.object({
  status: z.enum(PRESENCE_STATES),
  customText: z.string().max(100).optional().nullable(),
  customEmoji: z.string().max(16).optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(2000).optional().default(''),
  status: z.enum(['planning', 'active', 'on_hold', 'completed']).optional().default('active'),
  priority: z.enum(TASK_PRIORITIES).optional().default('medium'),
  deadline: z.string().datetime().optional().nullable(),
  channelId: z.string().optional().nullable(),
  memberIds: z.array(z.string()).optional().default([]),
});

export const createTaskSchema = z.object({
  projectId: z.string().optional().nullable(),
  channelId: z.string().optional().nullable(),
  sourceMessageId: z.string().optional().nullable(),
  parentTaskId: z.string().optional().nullable(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional().default(''),
  status: z.enum(TASK_STATUSES).optional().default('todo'),
  priority: z.enum(TASK_PRIORITIES).optional().default('medium'),
  assigneeId: z.string().optional().nullable(),
  dueDate: z.string().datetime().optional().nullable(),
  labels: z.array(z.string()).optional().default([]),
});

export const createWorkflowSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(500).optional().default(''),
  isActive: z.boolean().optional().default(true),
  triggerType: z.enum([
    'message_created',
    'member_joined',
    'keyword_matched',
    'task_created',
    'task_completed',
    'form_submitted',
    'scheduled',
    'file_uploaded',
  ]),
  triggerConfig: z.record(z.unknown()).optional().default({}),
  conditions: z.array(z.record(z.unknown())).optional().default([]),
  actions: z.array(
    z.object({
      type: z.enum([
        'send_message',
        'send_notification',
        'create_task',
        'assign_task',
        'send_email',
        'add_to_channel',
        'update_task_status',
        'create_reminder',
        'send_webhook',
      ]),
      config: z.record(z.unknown()),
      order: z.number().int().min(0),
    })
  ),
});
