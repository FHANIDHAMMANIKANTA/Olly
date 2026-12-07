import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { SOCKET_EVENTS } from '@olly/shared';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';
import { initRealtimeServer } from '../services/realtime.js';

describe('Olly Platform Multi-User Integration & Realtime Tests', () => {
  const app = createApp();
  let server: http.Server;
  let baseUrl = '';

  let userAToken = '';
  let userBToken = '';
  let workspaceAId = '';
  let workspaceBId = '';
  let generalChannelAId = '';
  let privateChannelAId = '';
  let userAId = '';
  let userBId = '';

  const emailA = `testa-${Date.now()}@olly.test`;
  const emailB = `testb-${Date.now()}@olly.test`;

  before(async () => {
    server = http.createServer(app);
    await initRealtimeServer(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it('registers two independent users with isolated workspaces and verifies OTP', async () => {
    const resA = await request(app).post('/api/auth/register').send({
      fullName: 'Alice Founder',
      email: emailA,
      password: 'Password123!',
      confirmPassword: 'Password123!',
      companyName: 'Alpha Inc',
      workspaceName: 'Alpha HQ',
      country: 'US',
      acceptTerms: true,
    });
    assert.equal(resA.status, 201);
    assert.equal(resA.body.success, true);
    userAToken = resA.body.data.accessToken;
    userAId = resA.body.data.user.id;
    workspaceAId = resA.body.data.workspace.id;
    generalChannelAId = resA.body.data.defaultChannels[0].id;

    const otpCode = resA.body.data.emailVerification.previewCode;
    assert.equal(otpCode.length, 8);

    const verifyRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ email: emailA, code: otpCode });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.verified, true);

    const preSend = await request(app)
      .post('/api/auth/signup-otp/send')
      .send({ email: emailB });
    assert.equal(preSend.status, 200);
    assert.equal(preSend.body.data.emailVerification.previewCode.length, 8);

    const preVerify = await request(app)
      .post('/api/auth/signup-otp/verify')
      .send({
        email: emailB,
        code: preSend.body.data.emailVerification.previewCode,
        challengeToken: preSend.body.data.challengeToken,
      });
    assert.equal(preVerify.status, 200);
    assert.equal(preVerify.body.data.verified, true);
    const verifiedEmailToken = preVerify.body.data.verifiedEmailToken;

    const resB = await request(app).post('/api/auth/register').send({
      fullName: 'Bob Collaborator',
      email: emailB,
      password: 'Password123!',
      confirmPassword: 'Password123!',
      companyName: 'Beta LLC',
      workspaceName: 'Beta Lab',
      country: 'UK',
      verifiedEmailToken,
      acceptTerms: true,
    });
    assert.equal(resB.status, 201);
    assert.equal(resB.body.data.user.emailVerified, true);
    userBToken = resB.body.data.accessToken;
    userBId = resB.body.data.user.id;
    workspaceBId = resB.body.data.workspace.id;
  });

  it('enforces strict tenant isolation between workspaces', async () => {
    const forbidden = await request(app)
      .get('/api/channels')
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.error.code, 'FORBIDDEN_WORKSPACE');

    const okB = await request(app)
      .get('/api/channels')
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceBId);
    assert.equal(okB.status, 200);
  });

  it('invites User B to Workspace A, accepts invite, and delivers real-time Socket.IO messages & threads', async () => {
    const inviteRes = await request(app)
      .post(`/api/workspaces/${workspaceAId}/invitations`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ email: emailB, roleName: 'member' });
    assert.equal(inviteRes.status, 201);
    const inviteToken = inviteRes.body.data.invitation.token;

    const acceptRes = await request(app)
      .post('/api/workspaces/invitations/accept')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ token: inviteToken });
    assert.equal(acceptRes.status, 200);

    const socketB: Socket = ioClient(baseUrl, {
      auth: { token: userBToken },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve) => socketB.on('connect', () => resolve()));
    socketB.emit(SOCKET_EVENTS.ROOM_JOIN, { type: 'channel', id: generalChannelAId });
    await new Promise((r) => setTimeout(r, 120));

    const receivedPromise = new Promise<{ content: string }>((resolve) => {
      socketB.on(SOCKET_EVENTS.MESSAGE_NEW, (msg) => resolve(msg));
    });

    const sendRes = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({
        channelId: generalChannelAId,
        content: 'Hello @Bob from integration test!',
      });
    assert.equal(sendRes.status, 201);
    const rootMsgId = sendRes.body.data.id;

    const received = await receivedPromise;
    assert.ok(received.content.includes('Hello @Bob'));
    socketB.disconnect();

    const replyRes = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({
        channelId: generalChannelAId,
        parentMessageId: rootMsgId,
        content: 'Thread reply from Bob!',
      });
    assert.equal(replyRes.status, 201);

    const reactRes = await request(app)
      .post(`/api/messages/${rootMsgId}/reactions`)
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ emoji: '🚀' });
    assert.equal(reactRes.status, 200);
    assert.equal(reactRes.body.data.action, 'added');

    const privRes = await request(app)
      .post('/api/channels')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ name: 'secret-exec', isPrivate: true, type: 'private' });
    assert.equal(privRes.status, 201);
    privateChannelAId = privRes.body.data.id;

    const privDenied = await request(app)
      .get(`/api/messages?channelId=${privateChannelAId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(privDenied.status, 403);
  });

  it('supports DMs, file upload/download, search, tasks, workflows, AI assistant, and audit logs', async () => {
    const dmRes = await request(app)
      .post('/api/conversations')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ participantIds: [userBId] });
    assert.equal(dmRes.status, 201);
    const convId = dmRes.body.data.id;

    const dmMsg = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ conversationId: convId, content: 'Direct message check' });
    assert.equal(dmMsg.status, 201);

    const uploadRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .attach('files', Buffer.from('hello olly workspace'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    assert.equal(uploadRes.status, 201);
    const fileId = uploadRes.body.data[0].id;

    const dlRes = await request(app)
      .get(`/api/files/${fileId}/download`)
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.text, 'hello olly workspace');

    const badUpload = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .attach('files', Buffer.from([0x4d, 0x5a, 0x90, 0x00]), {
        filename: 'fake.txt',
        contentType: 'text/plain',
      });
    assert.equal(badUpload.status, 400);

    const searchRes = await request(app)
      .get('/api/search?q=Hello')
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.body.data.messages.length > 0);

    const wfRes = await request(app)
      .post('/api/workflows')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({
        name: 'Outage Auto Task',
        triggerType: 'keyword_matched',
        triggerConfig: { keyword: 'outage', channelId: generalChannelAId },
        actions: [
          {
            type: 'create_task',
            order: 0,
            config: { title: 'Investigate outage alert', priority: 'urgent', assigneeId: userAId },
          },
        ],
      });
    assert.equal(wfRes.status, 201);

    await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ channelId: generalChannelAId, content: 'Heads up: seeing a minor outage in staging' });

    const tasksRes = await request(app)
      .get('/api/tasks')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(tasksRes.status, 200);
    assert.ok(tasksRes.body.data.some((t: { title: string }) => t.title === 'Investigate outage alert'));

    const aiDenied = await request(app)
      .post('/api/ai/assist')
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ action: 'summarize_channel', channelId: privateChannelAId });
    assert.equal(aiDenied.status, 200);
    assert.ok(aiDenied.body.data.answer.includes('Access denied'));

    const aiOk = await request(app)
      .post('/api/ai/assist')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ action: 'summarize_channel', channelId: generalChannelAId });
    assert.equal(aiOk.status, 200);
    assert.equal(aiOk.body.data.isAiGenerated, true);

    const auditRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.body.data.length > 0);

    const csvRes = await request(app)
      .get('/api/admin/analytics/export.csv')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes('channel_name'));

    // Direct-add teammate by personal email, trigger mention notification (Activity), and verify Thread resolve
    const directEmail = `teammate-${Date.now()}@gmail.com`;
    const directRes = await request(app)
      .post(`/api/workspaces/${workspaceAId}/members/direct-add`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ email: directEmail, fullName: 'Jordan', roleName: 'member' });
    assert.equal(directRes.status, 201);
    assert.equal(directRes.body.data.member.role.name, 'member');
    assert.ok(directRes.body.data.starterPassword);

    const directLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: directEmail, password: directRes.body.data.starterPassword });
    assert.equal(directLogin.status, 200);
    const directToken = directLogin.body.data.accessToken;

    const mentionMsg = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ channelId: generalChannelAId, content: 'Welcome @jordan to daily updates!' });
    assert.equal(mentionMsg.status, 201);

    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${directToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.body.data.unreadCount >= 1);

    const threadsAllRes = await request(app)
      .get('/api/messages/threads/all')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(threadsAllRes.status, 200);
    assert.ok(threadsAllRes.body.data.length >= 1);

    // Scheduled Meeting, Invite to Call, Join, and In-Meeting Chat
    const futureTime = new Date(Date.now() + 3600_000).toISOString();
    const mtgRes = await request(app)
      .post('/api/meetings')
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({
        title: 'Startup Daily Standup',
        isHuddle: false,
        scheduledStart: futureTime,
        channelId: generalChannelAId,
        inviteeIds: [userBId],
      });
    assert.equal(mtgRes.status, 201);
    assert.equal(mtgRes.body.data.status, 'scheduled');
    const meetingId = mtgRes.body.data.id;

    const inviteCallRes = await request(app)
      .post(`/api/meetings/${meetingId}/invite`)
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ userIds: [userBId], channelId: generalChannelAId });
    assert.equal(inviteCallRes.status, 200);

    const joinRes = await request(app)
      .post(`/api/meetings/${meetingId}/join`)
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(joinRes.status, 200);

    const chatPostRes = await request(app)
      .post(`/api/meetings/${meetingId}/chat`)
      .set('Authorization', `Bearer ${userBToken}`)
      .set('x-workspace-id', workspaceAId)
      .send({ content: 'Hello from inside the meeting chat!' });
    assert.equal(chatPostRes.status, 201);

    const chatGetRes = await request(app)
      .get(`/api/meetings/${meetingId}/chat`)
      .set('Authorization', `Bearer ${userAToken}`)
      .set('x-workspace-id', workspaceAId);
    assert.equal(chatGetRes.status, 200);
    assert.ok(chatGetRes.body.data.some((m: { content: string }) => m.content.includes('meeting chat')));
  });
});
