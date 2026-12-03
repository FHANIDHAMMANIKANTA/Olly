import { prisma } from './prisma.js';
import { createWorkspaceWithDefaults } from '../services/workspace.service.js';
import { hashPassword } from '../utils/crypto.js';

async function main() {
  console.log('[Seed] Seeding Olly database...');
  const passwordHash = await hashPassword('Password123!');

  const alex = await prisma.user.upsert({
    where: { email: 'alex@acme.dev' },
    update: {},
    create: {
      email: 'alex@acme.dev',
      passwordHash,
      fullName: 'Alex Rivera',
      displayName: 'alex',
      jobTitle: 'VP of Engineering',
      department: 'Engineering',
      location: 'San Francisco, CA',
      timezone: 'America/Los_Angeles',
      aboutMe: 'Building reliable distributed collaboration systems at Acme Corp.',
      skillsJson: JSON.stringify(['TypeScript', 'Architecture', 'Product Strategy']),
      emailVerified: true,
      isSystemAdmin: true,
    },
  });

  const maya = await prisma.user.upsert({
    where: { email: 'maya@acme.dev' },
    update: {},
    create: {
      email: 'maya@acme.dev',
      passwordHash,
      fullName: 'Maya Chen',
      displayName: 'maya',
      jobTitle: 'Lead Product Designer',
      department: 'Design',
      location: 'New York, NY',
      timezone: 'America/New_York',
      aboutMe: 'Design systems & accessibility advocate.',
      skillsJson: JSON.stringify(['UI/UX', 'Design Systems', 'WCAG 2.2']),
      emailVerified: true,
    },
  });

  const liam = await prisma.user.upsert({
    where: { email: 'liam@acme.dev' },
    update: {},
    create: {
      email: 'liam@acme.dev',
      passwordHash,
      fullName: 'Liam Patel',
      displayName: 'liam',
      jobTitle: 'Staff Backend Engineer',
      department: 'Engineering',
      location: 'Austin, TX',
      timezone: 'America/Chicago',
      aboutMe: 'WebRTC, Socket.IO, and database performance.',
      skillsJson: JSON.stringify(['Node.js', 'PostgreSQL', 'WebRTC']),
      emailVerified: true,
    },
  });

  let workspace = await prisma.workspace.findUnique({ where: { slug: 'acme-corp' } });
  if (!workspace) {
    const provisioned = await createWorkspaceWithDefaults({
      ownerId: alex.id,
      name: 'Acme Corp',
      slug: 'acme-corp',
      description: 'Acme Product & Engineering HQ on Olly',
      industry: 'Technology',
      companySize: '50-200',
      country: 'United States',
    });
    workspace = provisioned.workspace;
  }

  const adminRole = await prisma.role.findUnique({
    where: { workspaceId_name: { workspaceId: workspace.id, name: 'admin' } },
  });
  const memberRole = await prisma.role.findUnique({
    where: { workspaceId_name: { workspaceId: workspace.id, name: 'member' } },
  });

  if (adminRole) {
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId: maya.id } },
      update: {},
      create: { workspaceId: workspace.id, userId: maya.id, roleId: adminRole.id, department: 'Design' },
    });
  }
  if (memberRole) {
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId: liam.id } },
      update: {},
      create: { workspaceId: workspace.id, userId: liam.id, roleId: memberRole.id, department: 'Engineering' },
    });
  }

  // Additional channels
  const channelDefs = [
    { name: 'engineering', type: 'team', isPrivate: false, desc: 'Architecture, PR reviews, and backend discussions' },
    { name: 'design-system', type: 'project', isPrivate: false, desc: 'Olly UI tokens, components, and accessibility audits' },
    { name: 'announcements', type: 'announcement', isPrivate: false, desc: 'Official company-wide updates' },
    { name: 'leadership-sync', type: 'private', isPrivate: true, desc: 'Private leadership planning channel' },
  ];

  for (const def of channelDefs) {
    const ch = await prisma.channel.upsert({
      where: { workspaceId_name: { workspaceId: workspace.id, name: def.name } },
      update: {},
      create: {
        workspaceId: workspace.id,
        name: def.name,
        description: def.desc,
        type: def.type,
        isPrivate: def.isPrivate,
        createdById: alex.id,
      },
    });
    for (const u of [alex, maya, liam]) {
      if (def.isPrivate && u.id === liam.id) continue;
      await prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: ch.id, userId: u.id } },
        update: {},
        create: { channelId: ch.id, userId: u.id, role: u.id === alex.id ? 'admin' : 'member' },
      });
    }
  }

  const generalChannel = await prisma.channel.findUnique({
    where: { workspaceId_name: { workspaceId: workspace.id, name: 'general' } },
  });
  const engChannel = await prisma.channel.findUnique({
    where: { workspaceId_name: { workspaceId: workspace.id, name: 'engineering' } },
  });

  // Seed messages & thread if empty
  const msgCount = await prisma.message.count({ where: { workspaceId: workspace.id } });
  if (msgCount === 0 && generalChannel && engChannel) {
    const welcome = await prisma.message.create({
      data: {
        workspaceId: workspace.id,
        channelId: generalChannel.id,
        senderId: alex.id,
        content: 'Welcome to Acme Corp on Olly! Please check #engineering and #design-system for Q4 milestones.',
        isPinned: true,
      },
    });

    await prisma.pinnedMessage.create({
      data: {
        workspaceId: workspace.id,
        channelId: generalChannel.id,
        messageId: welcome.id,
        pinnedById: alex.id,
      },
    });

    await prisma.message.create({
      data: {
        workspaceId: workspace.id,
        channelId: generalChannel.id,
        parentMessageId: welcome.id,
        senderId: maya.id,
        content: 'Excited to be here! I just shared the updated UI tokens in our Canvas.',
      },
    });
    await prisma.messageThread.create({
      data: { rootMessageId: welcome.id, replyCount: 1, lastReplyAt: new Date() },
    });

    await prisma.message.create({
      data: {
        workspaceId: workspace.id,
        channelId: engChannel.id,
        senderId: liam.id,
        content: 'TODO: Finalize TURN server config and run load tests on Socket.IO Redis adapter before Friday.',
      },
    });
  }

  // Seed DM between Alex & Maya
  const dmCount = await prisma.directConversation.count({ where: { workspaceId: workspace.id } });
  if (dmCount === 0) {
    const dm = await prisma.directConversation.create({
      data: {
        workspaceId: workspace.id,
        isGroup: false,
        createdById: alex.id,
        members: {
          create: [{ userId: alex.id }, { userId: maya.id }],
        },
      },
    });
    await prisma.message.create({
      data: {
        workspaceId: workspace.id,
        conversationId: dm.id,
        senderId: maya.id,
        content: 'Hey Alex, ready to review the mobile navigation mockups whenever you have 5 mins!',
      },
    });
  }

  // Seed User Groups
  const devGroup = await prisma.userGroup.upsert({
    where: { workspaceId_handle: { workspaceId: workspace.id, handle: 'developers' } },
    update: {},
    create: {
      workspaceId: workspace.id,
      name: 'Developers',
      handle: 'developers',
      description: 'Core engineering team',
      createdById: alex.id,
      members: { create: [{ userId: alex.id }, { userId: liam.id }] },
    },
  });
  void devGroup;

  // Seed Project & Tasks
  const projCount = await prisma.project.count({ where: { workspaceId: workspace.id } });
  if (projCount === 0 && engChannel) {
    const project = await prisma.project.create({
      data: {
        workspaceId: workspace.id,
        channelId: engChannel.id,
        ownerId: alex.id,
        name: 'Olly 1.0 Launch',
        description: 'End-to-end launch readiness for real-time chat, huddles, canvases, and automation.',
        status: 'active',
        priority: 'high',
        deadline: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      },
    });

    await prisma.task.createMany({
      data: [
        {
          workspaceId: workspace.id,
          projectId: project.id,
          channelId: engChannel.id,
          creatorId: alex.id,
          assigneeId: liam.id,
          title: 'Configure TURN/STUN WebRTC relay for production',
          description: 'Ensure NAT traversal works across corporate firewalls.',
          status: 'in_progress',
          priority: 'high',
          dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
        },
        {
          workspaceId: workspace.id,
          projectId: project.id,
          channelId: engChannel.id,
          creatorId: alex.id,
          assigneeId: maya.id,
          title: 'Audit WCAG 2.2 AA contrast in dark mode',
          description: 'Verify all focus rings and semantic badges meet 4.5:1 ratio.',
          status: 'in_review',
          priority: 'medium',
          dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
        },
        {
          workspaceId: workspace.id,
          projectId: project.id,
          channelId: engChannel.id,
          creatorId: alex.id,
          assigneeId: alex.id,
          title: 'Publish deployment runbook and CI workflow',
          description: 'Verify Docker Compose + Nginx + GitHub Actions pipeline.',
          status: 'todo',
          priority: 'medium',
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      ],
    });
  }

  // Seed Collaborative Canvas
  const canvasCount = await prisma.canvas.count({ where: { workspaceId: workspace.id } });
  if (canvasCount === 0 && engChannel) {
    const initialContent = JSON.stringify({
      blocks: [
        { id: 'b1', type: 'heading', text: 'Q4 Engineering & Design Roadmap' },
        { id: 'b2', type: 'paragraph', text: 'Shared collaborative canvas for Acme Corp launch tracking.' },
        { id: 'b3', type: 'checklist', text: 'Real-time Socket.IO messaging & threads verified', checked: true },
        { id: 'b4', type: 'checklist', text: 'WebRTC peer-to-peer Huddles active', checked: true },
        { id: 'b5', type: 'code', text: 'docker compose -f infra/docker-compose.yml up -d' },
      ],
    });
    await prisma.canvas.create({
      data: {
        workspaceId: workspace.id,
        channelId: engChannel.id,
        createdById: maya.id,
        title: 'Q4 Engineering & Design Roadmap',
        contentJson: initialContent,
        isPinned: true,
        collaborators: { create: [{ userId: maya.id, permission: 'owner' }, { userId: alex.id, permission: 'edit' }] },
        versions: { create: { version: 1, contentJson: initialContent, editedById: maya.id } },
      },
    });
  }

  // Seed Sample Workflow
  const wfCount = await prisma.workflow.count({ where: { workspaceId: workspace.id } });
  if (wfCount === 0 && generalChannel) {
    await prisma.workflow.create({
      data: {
        workspaceId: workspace.id,
        createdById: alex.id,
        name: 'Auto-triage urgent messages',
        description: 'Automatically creates a high-priority task when a message mentions "urgent".',
        isActive: true,
        triggers: {
          create: {
            triggerType: 'keyword_matched',
            configJson: JSON.stringify({ keyword: 'urgent', channelId: generalChannel.id }),
          },
        },
        actions: {
          create: {
            actionType: 'create_task',
            configJson: JSON.stringify({
              title: 'Follow up on urgent message',
              priority: 'urgent',
              channelId: generalChannel.id,
            }),
            sortOrder: 0,
          },
        },
      },
    });
  }

  console.log('[Seed] Done! Demo accounts: alex@acme.dev / maya@acme.dev / liam@acme.dev (Password: Password123!)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
