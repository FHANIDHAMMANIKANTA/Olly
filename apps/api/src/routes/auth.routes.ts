import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { loginSchema, passwordSchema, registerSchema } from '@olly/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { sendTransactionalEmail } from '../services/email.service.js';
import { createWorkspaceWithDefaults } from '../services/workspace.service.js';
import {
  generateOtpCode,
  generateSecureToken,
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '../utils/crypto.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'production' ? 40 : 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Try again later.' },
  },
});

function setAuthCookies(
  res: import('express').Response,
  accessToken: string,
  refreshToken: string,
  rememberMe: boolean
) {
  const maxAgeRefresh = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
  const sameSiteMode: 'none' | 'lax' = env.COOKIE_SECURE ? 'none' : 'lax';
  res.cookie('olly_access_token', accessToken, {
    httpOnly: true,
    sameSite: sameSiteMode,
    secure: env.COOKIE_SECURE,
    maxAge: 15 * 60 * 1000,
  });
  res.cookie('olly_refresh_token', refreshToken, {
    httpOnly: true,
    sameSite: sameSiteMode,
    secure: env.COOKIE_SECURE,
    maxAge: maxAgeRefresh,
  });
}

authRouter.post('/register', authLimiter, async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this work email already exists');
    }

    const passwordHash = await hashPassword(body.password);
    const user = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash,
        fullName: body.fullName,
        displayName: body.fullName.split(' ')[0],
        emailVerified: false,
      },
    });

    const { workspace, defaultChannels } = await createWorkspaceWithDefaults({
      ownerId: user.id,
      name: body.workspaceName,
      description: `${body.companyName} workspace`,
      country: body.country,
    });

    const otp = generateOtpCode();
    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        type: 'email_otp',
        codeHash: hashToken(otp),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    const emailResult = await sendTransactionalEmail({
      to: user.email,
      subject: 'Verify your Olly account',
      text: `Your Olly verification code is: ${otp}. It expires in 15 minutes.`,
      html: `<p>Welcome to <strong>Olly</strong>!</p><p>Your verification code is: <strong>${otp}</strong></p>`,
      devCode: otp,
    });

    const sessionId = generateSecureToken(16);
    const refreshToken = signRefreshToken({ sub: user.id, sessionId });
    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      sessionId,
      isSystemAdmin: user.isSystemAdmin,
    });

    await prisma.userSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: hashToken(refreshToken),
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || null,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    setAuthCookies(res, accessToken, refreshToken, false);
    await recordAuditLog({
      workspaceId: workspace.id,
      actorId: user.id,
      action: 'auth.register',
      targetType: 'user',
      targetId: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    sendSuccess(
      res,
      {
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          displayName: user.displayName,
          emailVerified: user.emailVerified,
        },
        workspace,
        defaultChannels,
        accessToken,
        emailVerification: emailResult,
      },
      201
    );
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-email', authLimiter, async (req, res, next) => {
  try {
    const schema = z.object({
      email: z.string().trim().email().toLowerCase(),
      code: z.string().trim().min(6).max(8),
    });
    const { email, code } = schema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Account not found');
    }

    const token = await prisma.verificationToken.findFirst({
      where: {
        userId: user.id,
        type: 'email_otp',
        codeHash: hashToken(code),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!token) {
      throw new AppError(400, 'INVALID_OTP', 'Invalid or expired verification code');
    }

    await prisma.$transaction([
      prisma.verificationToken.update({
        where: { id: token.id },
        data: { usedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { emailVerified: true },
      }),
    ]);

    sendSuccess(res, { verified: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/resend-otp', authLimiter, async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().trim().email().toLowerCase() }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      sendSuccess(res, { sent: true });
      return;
    }

    const otp = generateOtpCode();
    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        type: 'email_otp',
        codeHash: hashToken(otp),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    const emailResult = await sendTransactionalEmail({
      to: user.email,
      subject: 'Your new Olly verification code',
      text: `Your verification code is: ${otp}`,
      html: `<p>Your verification code is: <strong>${otp}</strong></p>`,
      devCode: otp,
    });

    sendSuccess(res, { sent: true, emailVerification: emailResult });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user || !user.passwordHash || user.deletedAt) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.isDeactivated) {
      throw new AppError(403, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(
        423,
        'ACCOUNT_LOCKED',
        'Account temporarily locked due to repeated failed login attempts'
      );
    }

    const valid = await verifyPassword(body.password, user.passwordHash);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil: attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.mfaEnabled) {
      if (!body.mfaCode || body.mfaCode !== user.mfaSecret) {
        throw new AppError(403, 'MFA_REQUIRED', 'Multi-factor verification code required');
      }
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });

    const sessionId = generateSecureToken(16);
    const refreshToken = signRefreshToken({ sub: user.id, sessionId });
    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      sessionId,
      isSystemAdmin: user.isSystemAdmin,
    });

    const expiresMs = body.rememberMe
      ? 30 * 24 * 60 * 60 * 1000
      : 7 * 24 * 60 * 60 * 1000;

    await prisma.userSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: hashToken(refreshToken),
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || null,
        rememberMe: body.rememberMe,
        expiresAt: new Date(Date.now() + expiresMs),
      },
    });

    setAuthCookies(res, accessToken, refreshToken, body.rememberMe);
    await recordAuditLog({
      actorId: user.id,
      action: 'auth.login',
      targetType: 'session',
      targetId: sessionId,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: user.id, isDeactivated: false },
      include: { workspace: true, role: true },
    });

    sendSuccess(res, {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        jobTitle: user.jobTitle,
        department: user.department,
        timezone: user.timezone,
        emailVerified: user.emailVerified,
        mfaEnabled: user.mfaEnabled,
        isSystemAdmin: user.isSystemAdmin,
      },
      workspaces: memberships.map((m) => ({
        ...m.workspace,
        role: m.role.name,
      })),
      accessToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const refreshToken =
      (req.cookies?.olly_refresh_token as string | undefined) ||
      (req.body?.refreshToken as string | undefined);

    if (!refreshToken) {
      throw new AppError(401, 'NO_REFRESH_TOKEN', 'Refresh token missing');
    }

    const decoded = verifyRefreshToken(refreshToken);
    const session = await prisma.userSession.findUnique({
      where: { id: decoded.sessionId },
      include: { user: true },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt < new Date() ||
      session.refreshTokenHash !== hashToken(refreshToken)
    ) {
      throw new AppError(401, 'INVALID_REFRESH', 'Refresh token invalid or rotated');
    }

    // Rotate refresh token
    const newRefresh = signRefreshToken({ sub: session.userId, sessionId: session.id });
    const newAccess = signAccessToken({
      sub: session.userId,
      email: session.user.email,
      sessionId: session.id,
      isSystemAdmin: session.user.isSystemAdmin,
    });

    await prisma.userSession.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: hashToken(newRefresh),
        lastActiveAt: new Date(),
      },
    });

    setAuthCookies(res, newAccess, newRefresh, session.rememberMe);
    sendSuccess(res, { accessToken: newAccess });
  } catch (err) {
    if (err instanceof AppError) {
      next(err);
      return;
    }
    next(new AppError(401, 'INVALID_REFRESH', 'Unable to refresh session'));
  }
});

authRouter.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.user?.sessionId) {
      await prisma.userSession.updateMany({
        where: { id: req.user.sessionId, userId: req.user.id },
        data: { revokedAt: new Date() },
      });
    }
    res.clearCookie('olly_access_token');
    res.clearCookie('olly_refresh_token');
    sendSuccess(res, { loggedOut: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout-all', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    await prisma.userSession.updateMany({
      where: { userId: req.user!.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.clearCookie('olly_access_token');
    res.clearCookie('olly_refresh_token');
    sendSuccess(res, { loggedOutAll: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', authLimiter, async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().trim().email().toLowerCase() }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    let emailResult = undefined;
    if (user) {
      const code = generateOtpCode();
      await prisma.verificationToken.create({
        data: {
          userId: user.id,
          type: 'password_reset',
          codeHash: hashToken(code),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });
      emailResult = await sendTransactionalEmail({
        to: user.email,
        subject: 'Reset your Olly password',
        text: `Use this code to reset your Olly password: ${code}`,
        html: `<p>Your Olly password reset code is: <strong>${code}</strong></p>`,
        devCode: code,
      });
    }
    sendSuccess(res, {
      message: 'If an account matches that email, a reset code has been dispatched.',
      ...(env.NODE_ENV !== 'production' && emailResult ? { emailResult } : {}),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authLimiter, async (req, res, next) => {
  try {
    const schema = z
      .object({
        email: z.string().trim().email().toLowerCase(),
        code: z.string().trim().min(6),
        newPassword: passwordSchema,
        confirmPassword: z.string(),
      })
      .refine((d) => d.newPassword === d.confirmPassword, {
        message: 'Passwords do not match',
        path: ['confirmPassword'],
      });
    const body = schema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) {
      throw new AppError(400, 'INVALID_RESET', 'Invalid reset request');
    }

    const token = await prisma.verificationToken.findFirst({
      where: {
        userId: user.id,
        type: 'password_reset',
        codeHash: hashToken(body.code),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!token) {
      throw new AppError(400, 'INVALID_CODE', 'Invalid or expired reset code');
    }

    const passwordHash = await hashPassword(body.newPassword);
    await prisma.$transaction([
      prisma.verificationToken.update({ where: { id: token.id }, data: { usedAt: new Date() } }),
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      prisma.userSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    sendSuccess(res, { reset: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        displayName: true,
        avatarUrl: true,
        jobTitle: true,
        department: true,
        phone: true,
        location: true,
        timezone: true,
        aboutMe: true,
        skillsJson: true,
        socialLinksJson: true,
        privacySettingsJson: true,
        emailVerified: true,
        mfaEnabled: true,
        isSystemAdmin: true,
        presence: true,
        statuses: { where: { isActive: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');

    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: user.id, isDeactivated: false },
      include: {
        workspace: true,
        role: { include: { permissions: { include: { permission: true } } } },
      },
    });

    sendSuccess(res, {
      user,
      workspaces: memberships
        .filter((m) => !m.workspace.deletedAt)
        .map((m) => ({
          ...m.workspace,
          role: m.role.name,
          permissions: m.role.permissions.map((rp) => rp.permission.key),
        })),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/sessions', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const sessions = await prisma.userSession.findMany({
      where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        lastActiveAt: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { lastActiveAt: 'desc' },
    });
    sendSuccess(
      res,
      sessions.map((s) => ({ ...s, current: s.id === req.user!.sessionId }))
    );
  } catch (err) {
    next(err);
  }
});

authRouter.delete('/sessions/:sessionId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    await prisma.userSession.updateMany({
      where: { id: p(req.params.sessionId), userId: req.user!.id },
      data: { revokedAt: new Date() },
    });
    sendSuccess(res, { revoked: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/toggle', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { enabled, code } = z
      .object({ enabled: z.boolean(), code: z.string().min(4).max(16).optional() })
      .parse(req.body);
    const mfaSecret = enabled ? code || generateOtpCode() : null;
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { mfaEnabled: enabled, mfaSecret },
    });
    sendSuccess(res, { mfaEnabled: enabled, ...(enabled ? { recoveryOrPinCode: mfaSecret } : {}) });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/oauth/providers', (_req, res) => {
  sendSuccess(res, {
    google: {
      configured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      requiredEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    },
    microsoft: {
      configured: Boolean(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET),
      requiredEnv: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'],
    },
  });
});
