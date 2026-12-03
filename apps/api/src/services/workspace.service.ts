import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } from '@olly/shared';
import { prisma } from '../db/prisma.js';

export async function ensureGlobalPermissions(): Promise<Map<string, string>> {
  const keys = Object.values(PERMISSIONS);
  const existing = await prisma.permission.findMany();
  const map = new Map<string, string>(existing.map((p) => [p.key, p.id]));

  for (const key of keys) {
    if (!map.has(key)) {
      const [category] = key.split(':');
      const created = await prisma.permission.create({
        data: {
          key,
          category: category || 'general',
          description: `Permission to ${key.replace(':', ' ')}`,
        },
      });
      map.set(key, created.id);
    }
  }
  return map;
}

export function slugifyWorkspaceName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'workspace'
  );
}

export async function createWorkspaceWithDefaults(params: {
  ownerId: string;
  name: string;
  slug?: string;
  description?: string;
  industry?: string;
  companySize?: string;
  country?: string;
  timezone?: string;
  defaultLanguage?: string;
}) {
  const permMap = await ensureGlobalPermissions();

  let baseSlug = slugifyWorkspaceName(params.slug || params.name);
  let slug = baseSlug;
  let counter = 1;
  while (await prisma.workspace.findUnique({ where: { slug } })) {
    slug = `${baseSlug}-${counter++}`;
  }

  const workspace = await prisma.workspace.create({
    data: {
      name: params.name,
      slug,
      description: params.description ?? '',
      industry: params.industry ?? null,
      companySize: params.companySize ?? null,
      country: params.country ?? null,
      timezone: params.timezone ?? 'UTC',
      defaultLanguage: params.defaultLanguage ?? 'en',
    },
  });

  // Provision system roles + role permissions
  const roleMap = new Map<string, string>();
  for (const [roleName, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    const role = await prisma.role.create({
      data: {
        workspaceId: workspace.id,
        name: roleName,
        description: `Default ${roleName} role`,
        isSystem: true,
      },
    });
    roleMap.set(roleName, role.id);

    const rpData = perms
      .map((p) => permMap.get(p))
      .filter((id): id is string => Boolean(id))
      .map((permissionId) => ({ roleId: role.id, permissionId }));

    if (rpData.length > 0) {
      await prisma.rolePermission.createMany({ data: rpData });
    }
  }

  const ownerRoleId = roleMap.get('owner')!;
  await prisma.workspaceMember.create({
    data: {
      workspaceId: workspace.id,
      userId: params.ownerId,
      roleId: ownerRoleId,
      isGuest: false,
    },
  });

  // Create default Free subscription
  await prisma.subscription.create({
    data: {
      workspaceId: workspace.id,
      planId: 'free',
      billingCycle: 'monthly',
      status: 'active',
      seats: 15,
    },
  });

  // Create default #general and #random channels
  const generalChannel = await prisma.channel.create({
    data: {
      workspaceId: workspace.id,
      name: 'general',
      description: 'Company-wide announcements and team-wide discussions',
      topic: 'Welcome to Olly!',
      purpose: 'General team communication',
      type: 'public',
      isPrivate: false,
      isDefault: true,
      createdById: params.ownerId,
    },
  });

  const randomChannel = await prisma.channel.create({
    data: {
      workspaceId: workspace.id,
      name: 'random',
      description: 'Non-work banter, celebrations, and watercooler chats',
      type: 'public',
      isPrivate: false,
      isDefault: true,
      createdById: params.ownerId,
    },
  });

  await prisma.channelMember.createMany({
    data: [
      { channelId: generalChannel.id, userId: params.ownerId, role: 'admin' },
      { channelId: randomChannel.id, userId: params.ownerId, role: 'admin' },
    ],
  });

  return { workspace, defaultChannels: [generalChannel, randomChannel] };
}
