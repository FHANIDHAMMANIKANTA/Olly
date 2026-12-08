import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { loginSchema, passwordSchema, registerSchema } from '@olly/shared';
import { env, getAllowedCorsOrigins } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { sendTransactionalEmail } from '../services/email.service.js';
import {
  getSupabaseAuthSettings,
  isSupabaseClientConfigured,
  isSupabaseConfigured,
  syncMemberToSupabaseDatastore,
  syncSupabaseAuthUser,
  syncUserToSupabaseDatastore,
  syncWorkspaceToSupabaseDatastore,
  verifySupabaseAccessToken,
} from '../services/supabase.service.js';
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

function buildOtpEmailHtml(title: string, intro: string, otp: string): string {
  return `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;color:#0f172a;">
      <div style="font-size:20px;font-weight:800;color:#4f46e5;margin-bottom:8px;">OllySpace</div>
      <h2 style="margin:0 0 10px;font-size:20px;color:#0f172a;">${title}</h2>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569;">${intro}</p>
      <div style="padding:16px 20px;border-radius:12px;background:linear-gradient(135deg,#eef2ff,#f5f3ff);border:1px solid #c7d2fe;text-align:center;margin-bottom:18px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#6366f1;font-weight:700;margin-bottom:6px;">8-Character Verification OTP</div>
        <div style="font-family:'Courier New',monospace;font-size:28px;font-weight:800;letter-spacing:6px;color:#312e81;">${otp}</div>
      </div>
      <p style="margin:0;font-size:12px;color:#64748b;">This code expires in 15 minutes. If you did not request this, you can safely ignore this email.</p>
    </div>
  `;
}

function verifyPreVerifiedEmailToken(token: string | undefined, expectedEmail: string): boolean {
  if (!token) return false;
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as {
      purpose?: string;
      email?: string;
    };
    return (
      decoded.purpose === 'signup_email_verified' &&
      decoded.email?.toLowerCase() === expectedEmail.toLowerCase()
    );
  } catch {
    return false;
  }
}

authRouter.post('/signup-otp/send', authLimiter, async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().trim().email().toLowerCase() }).parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new AppError(
        409,
        'EMAIL_EXISTS',
        'An account with this email already exists. Try signing in.'
      );
    }

    const otp = generateOtpCode(8);
    const challengeToken = jwt.sign(
      { purpose: 'signup_otp', email, codeHash: hashToken(otp) },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '15m' }
    );

    const emailResult = await sendTransactionalEmail({
      to: email,
      subject: `Verify your email for OllySpace (${otp})`,
      text: `Welcome to OllySpace! Your 8-character email verification OTP is: ${otp}. It expires in 15 minutes.`,
      html: buildOtpEmailHtml(
        'Verify your email address',
        'Enter this 8-character OTP code on the OllySpace Sign Up page to verify your email.',
        otp
      ),
      devCode: otp,
    });

    sendSuccess(res, {
      sent: true,
      challengeToken,
      emailVerification: emailResult,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/signup-otp/verify', authLimiter, async (req, res, next) => {
  try {
    const schema = z.object({
      email: z.string().trim().email().toLowerCase(),
      code: z.string().trim().min(8, 'Enter all 8 characters of your OTP').max(8),
      challengeToken: z.string().min(10),
    });
    const body = schema.parse(req.body);

    let decoded: { purpose?: string; email?: string; codeHash?: string };
    try {
      decoded = jwt.verify(body.challengeToken, env.JWT_ACCESS_SECRET) as {
        purpose?: string;
        email?: string;
        codeHash?: string;
      };
    } catch {
      throw new AppError(400, 'OTP_EXPIRED', 'Verification session expired. Request a new 8-character OTP.');
    }

    if (
      decoded.purpose !== 'signup_otp' ||
      decoded.email?.toLowerCase() !== body.email ||
      decoded.codeHash !== hashToken(body.code.toUpperCase())
    ) {
      throw new AppError(400, 'INVALID_OTP', 'Invalid 8-character OTP code. Please check and try again.');
    }

    const verifiedEmailToken = jwt.sign(
      { purpose: 'signup_email_verified', email: body.email },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '30m' }
    );

    sendSuccess(res, { verified: true, verifiedEmailToken });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/register', authLimiter, async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this work email already exists');
    }

    const preVerified = verifyPreVerifiedEmailToken(body.verifiedEmailToken, body.email);
    const passwordHash = await hashPassword(body.password);
    const user = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash,
        fullName: body.fullName,
        displayName: body.fullName.split(' ')[0],
        ...(body.avatarUrl ? { avatarUrl: body.avatarUrl } : {}),
        emailVerified: preVerified,
      },
    });

    const { workspace, defaultChannels } = await createWorkspaceWithDefaults({
      ownerId: user.id,
      name: body.workspaceName,
      description: `${body.companyName} workspace`,
      companySize: body.companySize,
      country: body.country,
    });

    let emailResult: { delivered: boolean; mode: string; previewCode?: string; error?: string; alreadyVerified?: boolean } = {
      delivered: true,
      mode: 'pre_verified',
      alreadyVerified: true,
    };

    if (!preVerified) {
      const otp = generateOtpCode(8);
      await prisma.verificationToken.create({
        data: {
          userId: user.id,
          type: 'email_otp',
          codeHash: hashToken(otp),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });

      emailResult = await sendTransactionalEmail({
        to: user.email,
        subject: `Verify your OllySpace account (${otp})`,
        text: `Your OllySpace 8-character verification code is: ${otp}. It expires in 15 minutes.`,
        html: buildOtpEmailHtml(
          'Welcome to OllySpace!',
          'Use the 8-character OTP code below to verify your email address.',
          otp
        ),
        devCode: otp,
      });
    }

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
    void syncSupabaseAuthUser({
      email: user.email,
      password: body.password,
      fullName: user.fullName,
      emailConfirm: true,
    });
    void syncUserToSupabaseDatastore({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      displayName: user.displayName,
      emailVerified: user.emailVerified,
    });
    void syncWorkspaceToSupabaseDatastore({
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      description: workspace.description,
      country: workspace.country,
      ownerId: user.id,
    });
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
          avatarUrl: user.avatarUrl,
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
        codeHash: hashToken(code.toUpperCase()),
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

    const otp = generateOtpCode(8);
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
      subject: `Your new OllySpace verification code (${otp})`,
      text: `Your 8-character verification code is: ${otp}`,
      html: buildOtpEmailHtml(
        'Your new verification code',
        'Use this 8-character OTP code to verify your OllySpace account.',
        otp
      ),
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
    if (!user || user.deletedAt) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    if (!user.passwordHash) {
      throw new AppError(
        401,
        'OAUTH_ACCOUNT',
        'This account uses Google Sign-In. Click "Continue with Google" or reset your password.'
      );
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
        codeHash: hashToken(body.code.toUpperCase()),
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

function resolveOAuthRedirect(rawRedirect?: string): string {
  const fallback = `${env.APP_URL.replace(/\/$/, '')}/oauth/callback`;
  if (!rawRedirect) return fallback;
  try {
    const parsed = new URL(rawRedirect);
    const allowedOrigins = getAllowedCorsOrigins();
    if (allowedOrigins.includes(parsed.origin)) {
      return parsed.toString();
    }
  } catch {
    // fallback below
  }
  return fallback;
}

function buildLoginErrorRedirect(callbackRedirectUrl: string, message: string): string {
  try {
    const u = new URL(callbackRedirectUrl);
    u.pathname = u.pathname.replace(/\/oauth\/callback\/?$/, '/login');
    if (!u.pathname.endsWith('/login')) {
      u.pathname = '/login';
    }
    u.hash = '';
    u.search = `oauth_error=${encodeURIComponent(message)}`;
    return u.toString();
  } catch {
    return `${env.APP_URL.replace(/\/$/, '')}/login?oauth_error=${encodeURIComponent(message)}`;
  }
}

async function acceptPendingInvitesForUser(
  userId: string,
  email: string,
  explicitInviteToken?: string
): Promise<number> {
  const now = new Date();
  const invites = await prisma.workspaceInvitation.findMany({
    where: {
      status: 'pending',
      expiresAt: { gt: now },
      OR: [
        ...(explicitInviteToken ? [{ token: explicitInviteToken }] : []),
        { email: email.toLowerCase() },
      ],
    },
  });

  let accepted = 0;
  for (const invite of invites) {
    const role =
      (await prisma.role.findUnique({
        where: { workspaceId_name: { workspaceId: invite.workspaceId, name: invite.roleName } },
      })) ||
      (await prisma.role.findFirst({ where: { workspaceId: invite.workspaceId, name: 'member' } }));
    if (!role) continue;

    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId } },
      update: { isDeactivated: false, roleId: role.id },
      create: {
        workspaceId: invite.workspaceId,
        userId,
        roleId: role.id,
        isGuest: invite.roleName === 'guest',
      },
    });

    const defaultChannels = await prisma.channel.findMany({
      where: { workspaceId: invite.workspaceId, isDefault: true, isPrivate: false },
    });
    for (const ch of defaultChannels) {
      await prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: ch.id, userId } },
        update: {},
        create: { channelId: ch.id, userId, role: 'member' },
      });
    }

    await prisma.workspaceInvitation.update({
      where: { id: invite.id },
      data: { status: 'accepted', acceptedAt: now },
    });
    accepted++;
  }
  return accepted;
}

authRouter.get('/oauth/providers', async (_req, res) => {
  const apiBase = env.API_URL.replace(/\/$/, '');
  const supabaseSettings = await getSupabaseAuthSettings();
  sendSuccess(res, {
    google: {
      configured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      clientId: env.GOOGLE_CLIENT_ID || null,
      callbackUrl: `${apiBase}/api/auth/oauth/google/callback`,
      requiredEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    },
    supabase: {
      configured: isSupabaseConfigured(),
      clientConfigured: isSupabaseClientConfigured(),
      url: isSupabaseClientConfigured() ? env.SUPABASE_URL : null,
      publishableKey: isSupabaseClientConfigured() ? env.SUPABASE_PUBLISHABLE_KEY : null,
      googleEnabled: supabaseSettings.googleEnabled,
      emailEnabled: supabaseSettings.emailEnabled,
    },
    microsoft: {
      configured: Boolean(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET),
      requiredEnv: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'],
    },
  });
});

async function completeExternalOAuthLogin(
  req: import('express').Request,
  res: import('express').Response,
  identity: {
    externalId: string;
    email: string;
    emailVerified: boolean;
    fullName: string;
    avatarUrl: string | null;
    provider: string;
  },
  options: {
    inviteToken?: string | null;
    workspaceName?: string;
    companyName?: string;
    country?: string;
  } = {}
) {
  let user = await prisma.user.findUnique({ where: { email: identity.email } });
  if (user?.deletedAt || user?.isDeactivated) {
    throw new AppError(403, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated');
  }

  const firstName = identity.fullName.split(' ')[0] || 'My';
  if (!user) {
    user = await prisma.user.create({
      data: {
        email: identity.email,
        fullName: identity.fullName,
        displayName: firstName,
        avatarUrl: identity.avatarUrl,
        emailVerified: identity.emailVerified,
        oauthProvider: identity.provider,
        oauthId: identity.externalId,
      },
    });
  } else {
    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: user.emailVerified || identity.emailVerified,
        oauthProvider: user.oauthProvider || identity.provider,
        oauthId: user.oauthId || identity.externalId,
        avatarUrl: user.avatarUrl || identity.avatarUrl,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
  }

  await acceptPendingInvitesForUser(user.id, identity.email, options.inviteToken || undefined);

  let memberships = await prisma.workspaceMember.findMany({
    where: { userId: user.id, isDeactivated: false },
    include: {
      workspace: true,
      role: { include: { permissions: { include: { permission: true } } } },
    },
  });

  if (memberships.filter((m) => !m.workspace.deletedAt).length === 0) {
    const wsName = options.workspaceName || `${firstName}'s Workspace`;
    const desc = options.companyName
      ? `${options.companyName} workspace`
      : `${identity.fullName}'s team workspace`;
    const created = await createWorkspaceWithDefaults({
      ownerId: user.id,
      name: wsName,
      description: desc,
      country: options.country || 'Global',
    });
    void syncWorkspaceToSupabaseDatastore({
      id: created.workspace.id,
      name: created.workspace.name,
      slug: created.workspace.slug,
      description: created.workspace.description,
      country: created.workspace.country,
      ownerId: user.id,
    });
    memberships = await prisma.workspaceMember.findMany({
      where: { userId: user.id, isDeactivated: false },
      include: {
        workspace: true,
        role: { include: { permissions: { include: { permission: true } } } },
      },
    });
  }

  void syncSupabaseAuthUser({
    email: user.email,
    fullName: user.fullName,
    emailConfirm: true,
  });
  void syncUserToSupabaseDatastore({
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    oauthProvider: user.oauthProvider,
    emailVerified: user.emailVerified,
  });
  for (const m of memberships) {
    if (!m.workspace.deletedAt) {
      void syncMemberToSupabaseDatastore({
        id: m.id,
        workspaceId: m.workspaceId,
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        roleName: m.role.name,
        department: m.department,
        isDeactivated: m.isDeactivated,
      });
    }
  }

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
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });

  setAuthCookies(res, accessToken, refreshToken, true);
  return {
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      emailVerified: user.emailVerified,
    },
    workspaces: memberships
      .filter((m) => !m.workspace.deletedAt)
      .map((m) => ({
        ...m.workspace,
        role: m.role.name,
        permissions: m.role.permissions.map((rp) => rp.permission.key),
      })),
    accessToken,
  };
}

authRouter.post('/supabase', authLimiter, async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const headerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const schema = z.object({
      accessToken: z.string().min(10).optional(),
      inviteToken: z.string().optional().nullable(),
      workspaceName: z.string().trim().min(2).max(100).optional(),
      companyName: z.string().trim().min(2).max(100).optional(),
      country: z.string().trim().min(2).max(80).optional(),
    });
    const body = schema.parse(req.body || {});
    const rawToken = body.accessToken || headerToken;
    if (!rawToken) {
      throw new AppError(401, 'MISSING_TOKEN', 'Supabase access token is required');
    }

    const identity = await verifySupabaseAccessToken(rawToken);
    const session = await completeExternalOAuthLogin(
      req,
      res,
      {
        externalId: identity.supabaseUserId,
        email: identity.email,
        emailVerified: identity.emailVerified,
        fullName: identity.fullName,
        avatarUrl: identity.avatarUrl,
        provider: identity.provider,
      },
      body
    );
    sendSuccess(res, session);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/google/id-token', authLimiter, async (req, res, next) => {
  try {
    const schema = z.object({
      idToken: z.string().min(20),
      inviteToken: z.string().optional().nullable(),
      workspaceName: z.string().trim().min(2).max(100).optional(),
      companyName: z.string().trim().min(2).max(100).optional(),
      country: z.string().trim().min(2).max(80).optional(),
    });
    const body = schema.parse(req.body || {});
    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(body.idToken)}`,
      { signal: AbortSignal.timeout(5000) }
    );
    const info = (await verifyRes.json()) as {
      sub?: string;
      aud?: string;
      iss?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
      error_description?: string;
    };

    const validIssuer =
      info.iss === 'https://accounts.google.com' || info.iss === 'accounts.google.com';
    const emailVerified = info.email_verified === true || info.email_verified === 'true';

    if (!verifyRes.ok || !info.sub || !info.email || !validIssuer || !emailVerified) {
      throw new AppError(
        401,
        'INVALID_GOOGLE_TOKEN',
        info.error_description || 'Invalid Google ID token'
      );
    }

    if (env.GOOGLE_CLIENT_ID && info.aud !== env.GOOGLE_CLIENT_ID) {
      throw new AppError(401, 'INVALID_AUDIENCE', 'Google token audience mismatch');
    }

    const email = info.email.trim().toLowerCase();
    const session = await completeExternalOAuthLogin(
      req,
      res,
      {
        externalId: info.sub,
        email,
        emailVerified: true,
        fullName: info.name?.trim() || email.split('@')[0],
        avatarUrl: info.picture || null,
        provider: 'google',
      },
      body
    );
    sendSuccess(res, session);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/oauth/google', (req, res) => {
  const rawRedirect = typeof req.query.redirect === 'string' ? req.query.redirect : undefined;
  const inviteToken = typeof req.query.invite === 'string' ? req.query.invite : undefined;
  const safeRedirect = resolveOAuthRedirect(rawRedirect);

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.redirect(
      buildLoginErrorRedirect(
        safeRedirect,
        'Google Sign-In is not configured yet on the backend (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).'
      )
    );
    return;
  }

  const state = jwt.sign(
    { purpose: 'google_oauth', redirect: safeRedirect, invite: inviteToken },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '10m' }
  );

  const callbackUrl = `${env.API_URL.replace(/\/$/, '')}/api/auth/oauth/google/callback`;
  const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleAuthUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  googleAuthUrl.searchParams.set('redirect_uri', callbackUrl);
  googleAuthUrl.searchParams.set('response_type', 'code');
  googleAuthUrl.searchParams.set('scope', 'openid email profile');
  googleAuthUrl.searchParams.set('prompt', 'select_account');
  googleAuthUrl.searchParams.set('state', state);

  res.redirect(googleAuthUrl.toString());
});

authRouter.get('/oauth/google/callback', async (req, res) => {
  const defaultRedirect = resolveOAuthRedirect();
  const rawState = typeof req.query.state === 'string' ? req.query.state : '';

  let parsedState: { purpose?: string; redirect?: string; invite?: string } = {};
  try {
    parsedState = jwt.verify(rawState, env.JWT_ACCESS_SECRET) as {
      purpose?: string;
      redirect?: string;
      invite?: string;
    };
  } catch {
    res.redirect(buildLoginErrorRedirect(defaultRedirect, 'Google Sign-In session expired. Please try again.'));
    return;
  }

  const safeRedirect = resolveOAuthRedirect(parsedState.redirect);
  if (parsedState.purpose !== 'google_oauth') {
    res.redirect(buildLoginErrorRedirect(safeRedirect, 'Invalid Google OAuth state.'));
    return;
  }

  if (typeof req.query.error === 'string') {
    res.redirect(buildLoginErrorRedirect(safeRedirect, `Google sign-in cancelled (${req.query.error}).`));
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (!code || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.redirect(buildLoginErrorRedirect(safeRedirect, 'Missing Google authorization code or credentials.'));
    return;
  }

  try {
    const callbackUrl = `${env.API_URL.replace(/\/$/, '')}/api/auth/oauth/google/callback`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: callbackUrl,
        grant_type: 'authorization_code',
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: string; error_description?: string };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error_description || tokenJson.error || 'Failed to verify Google login');
    }

    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const profile = (await profileRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      given_name?: string;
      picture?: string;
    };

    const email = profile.email?.trim().toLowerCase();
    if (!profileRes.ok || !email || !profile.sub || profile.email_verified === false) {
      throw new Error('Google account email is missing or not verified.');
    }

    let user = await prisma.user.findUnique({ where: { email } });
    if (user?.deletedAt || user?.isDeactivated) {
      throw new Error('This Olly account has been deactivated.');
    }

    const fullName = profile.name?.trim() || email.split('@')[0];
    const firstName = profile.given_name?.trim() || fullName.split(' ')[0] || 'My';

    if (!user) {
      user = await prisma.user.create({
        data: {
          email,
          fullName,
          displayName: firstName,
          avatarUrl: profile.picture || null,
          emailVerified: true,
          oauthProvider: 'google',
          oauthId: profile.sub,
        },
      });
    } else {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerified: true,
          oauthProvider: 'google',
          oauthId: profile.sub,
          avatarUrl: user.avatarUrl || profile.picture || null,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
    }

    await acceptPendingInvitesForUser(user.id, email, parsedState.invite);

    let memberships = await prisma.workspaceMember.findMany({
      where: { userId: user.id, isDeactivated: false },
      include: { workspace: true, role: true },
    });

    if (memberships.filter((m) => !m.workspace.deletedAt).length === 0) {
      const created = await createWorkspaceWithDefaults({
        ownerId: user.id,
        name: `${firstName}'s Workspace`,
        description: `${fullName}'s team workspace`,
        country: 'Global',
      });
      void syncWorkspaceToSupabaseDatastore({
        id: created.workspace.id,
        name: created.workspace.name,
        slug: created.workspace.slug,
        description: created.workspace.description,
        country: created.workspace.country,
        ownerId: user.id,
      });
      memberships = await prisma.workspaceMember.findMany({
        where: { userId: user.id, isDeactivated: false },
        include: { workspace: true, role: true },
      });
    }

    void syncSupabaseAuthUser({
      email: user.email,
      fullName: user.fullName,
      emailConfirm: true,
    });
    void syncUserToSupabaseDatastore({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      oauthProvider: user.oauthProvider,
      emailVerified: user.emailVerified,
    });
    for (const m of memberships) {
      if (!m.workspace.deletedAt) {
        void syncMemberToSupabaseDatastore({
          id: m.id,
          workspaceId: m.workspaceId,
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          roleName: m.role.name,
          department: m.department,
          isDeactivated: m.isDeactivated,
        });
      }
    }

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
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    setAuthCookies(res, accessToken, refreshToken, true);
    const targetUrl = new URL(safeRedirect);
    targetUrl.hash = `token=${encodeURIComponent(accessToken)}`;
    res.redirect(targetUrl.toString());
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Google Sign-In failed';
    res.redirect(buildLoginErrorRedirect(safeRedirect, msg));
  }
});
