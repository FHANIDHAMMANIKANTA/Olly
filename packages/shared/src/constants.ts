export const PERMISSIONS = {
  WORKSPACE_READ: 'workspace:read',
  WORKSPACE_UPDATE: 'workspace:update',
  WORKSPACE_DELETE: 'workspace:delete',
  WORKSPACE_EXPORT: 'workspace:export',
  MEMBERS_INVITE: 'members:invite',
  MEMBERS_MANAGE: 'members:manage',
  ROLES_MANAGE: 'roles:manage',
  CHANNELS_CREATE: 'channels:create',
  CHANNELS_MANAGE: 'channels:manage',
  CHANNELS_DELETE: 'channels:delete',
  MESSAGES_SEND: 'messages:send',
  MESSAGES_DELETE_ANY: 'messages:delete_any',
  MESSAGES_PIN: 'messages:pin',
  FILES_UPLOAD: 'files:upload',
  FILES_DELETE_ANY: 'files:delete_any',
  CANVASES_MANAGE: 'canvases:manage',
  PROJECTS_MANAGE: 'projects:manage',
  TASKS_MANAGE: 'tasks:manage',
  WORKFLOWS_MANAGE: 'workflows:manage',
  INTEGRATIONS_MANAGE: 'integrations:manage',
  AI_USE: 'ai:use',
  AI_ADMIN: 'ai:admin',
  ANALYTICS_VIEW: 'analytics:view',
  AUDIT_VIEW: 'audit:view',
  BILLING_MANAGE: 'billing:manage',
  SECURITY_MANAGE: 'security:manage',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const DEFAULT_ROLE_PERMISSIONS: Record<string, PermissionKey[]> = {
  owner: Object.values(PERMISSIONS),
  admin: Object.values(PERMISSIONS).filter((p) => p !== PERMISSIONS.WORKSPACE_DELETE),
  member: [
    PERMISSIONS.WORKSPACE_READ,
    PERMISSIONS.MEMBERS_INVITE,
    PERMISSIONS.CHANNELS_CREATE,
    PERMISSIONS.MESSAGES_SEND,
    PERMISSIONS.MESSAGES_PIN,
    PERMISSIONS.FILES_UPLOAD,
    PERMISSIONS.CANVASES_MANAGE,
    PERMISSIONS.PROJECTS_MANAGE,
    PERMISSIONS.TASKS_MANAGE,
    PERMISSIONS.AI_USE,
    PERMISSIONS.ANALYTICS_VIEW,
  ],
  guest: [
    PERMISSIONS.WORKSPACE_READ,
    PERMISSIONS.MESSAGES_SEND,
    PERMISSIONS.FILES_UPLOAD,
  ],
};

export const CHANNEL_TYPES = [
  'public',
  'private',
  'announcement',
  'project',
  'team',
  'temporary',
  'readonly',
] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

export const PRESENCE_STATES = ['active', 'away', 'dnd', 'offline'] as const;
export type PresenceState = (typeof PRESENCE_STATES)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const SUBSCRIPTION_PLANS = {
  free: {
    id: 'free',
    name: 'Free',
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    maxMembers: 25,
    maxStorageMb: 10240,
    maxWorkflows: 25,
    aiMonthlyQueries: 500,
    features: [
      'Unlimited public & private channels',
      '1:1 & group DMs + WebRTC meetings',
      'Tasks, Canvases & 25 workflows',
      '10 GB file storage & search',
    ],
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    monthlyPriceCents: 800,
    annualPriceCents: 650,
    maxMembers: 100,
    maxStorageMb: 25600,
    maxWorkflows: 20,
    aiMonthlyQueries: 500,
    features: ['Private & announcement channels', 'Huddles & screen share', '25 GB storage', '20 workflows'],
  },
  professional: {
    id: 'professional',
    name: 'Professional',
    monthlyPriceCents: 1500,
    annualPriceCents: 1200,
    maxMembers: 500,
    maxStorageMb: 102400,
    maxWorkflows: 100,
    aiMonthlyQueries: 5000,
    features: ['Unlimited workflows', 'Custom roles & user groups', 'AI Assistant', '100 GB storage'],
  },
  business: {
    id: 'business',
    name: 'Business',
    monthlyPriceCents: 2400,
    annualPriceCents: 2000,
    maxMembers: 2500,
    maxStorageMb: 512000,
    maxWorkflows: -1,
    aiMonthlyQueries: 25000,
    features: ['Audit logs & retention policies', 'SAML/Enterprise SSO ready', '500 GB storage', 'Priority analytics'],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    monthlyPriceCents: 4500,
    annualPriceCents: 3800,
    maxMembers: -1,
    maxStorageMb: -1,
    maxWorkflows: -1,
    aiMonthlyQueries: -1,
    features: ['Unlimited seats & storage', 'Dedicated compliance controls', 'Custom SLA', 'Full API & webhook suite'],
  },
} as const;

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'audio/mpeg',
  'audio/mp3',
  'audio/webm',
  'audio/ogg',
  'video/mp4',
  'video/webm',
  'application/zip',
  'application/x-zip-compressed',
]);

export const SOCKET_EVENTS = {
  MESSAGE_NEW: 'message:new',
  MESSAGE_UPDATE: 'message:update',
  MESSAGE_DELETE: 'message:delete',
  MESSAGE_REACTION: 'message:reaction',
  MESSAGE_READ: 'message:read',
  TYPING_START: 'typing:start',
  TYPING_STOP: 'typing:stop',
  USER_ONLINE: 'user:online',
  USER_OFFLINE: 'user:offline',
  PRESENCE_UPDATE: 'presence:update',
  NOTIFICATION_NEW: 'notification:new',
  CHANNEL_MEMBER_ADDED: 'channel:member_added',
  CHANNEL_MEMBER_REMOVED: 'channel:member_removed',
  THREAD_REPLY: 'thread:reply',
  HUDDLE_STARTED: 'huddle:started',
  HUDDLE_JOINED: 'huddle:joined',
  HUDDLE_LEFT: 'huddle:left',
  HUDDLE_SIGNAL: 'huddle:signal',
  CANVAS_OP: 'canvas:op',
  CANVAS_CURSOR: 'canvas:cursor',
  TASK_UPDATED: 'task:updated',
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
} as const;
