import { Router } from 'express';
import Stripe from 'stripe';
import { z } from 'zod';
import { PERMISSIONS, SUBSCRIPTION_PLANS } from '@olly/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { AppError, sendSuccess } from '../utils/response.js';

export const billingRouter = Router();

const stripeClient = env.STRIPE_SECRET_KEY
  ? new Stripe(env.STRIPE_SECRET_KEY)
  : null;

// Stripe webhook (raw body verification when configured)
billingRouter.post('/webhook', async (req, res, next) => {
  try {
    if (!stripeClient || !env.STRIPE_WEBHOOK_SECRET) {
      throw new AppError(400, 'STRIPE_UNCONFIGURED', 'Stripe webhook secret is not configured');
    }
    const sig = req.headers['stripe-signature'] as string;
    const rawBody = req.body as Buffer;
    const event = stripeClient.webhooks.constructEvent(rawBody, sig, env.STRIPE_WEBHOOK_SECRET);

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const workspaceId = session.metadata?.workspaceId;
      const planId = session.metadata?.planId || 'starter';
      const billingCycle = session.metadata?.billingCycle || 'monthly';
      if (workspaceId) {
        const plan = SUBSCRIPTION_PLANS[planId as keyof typeof SUBSCRIPTION_PLANS] || SUBSCRIPTION_PLANS.starter;
        await prisma.subscription.upsert({
          where: { workspaceId },
          update: {
            planId: plan.id,
            billingCycle,
            status: 'active',
            seats: plan.maxMembers === -1 ? 9999 : plan.maxMembers,
            stripeCustomerId: String(session.customer || ''),
            stripeSubId: String(session.subscription || ''),
          },
          create: {
            workspaceId,
            planId: plan.id,
            billingCycle,
            status: 'active',
            seats: plan.maxMembers === -1 ? 9999 : plan.maxMembers,
            stripeCustomerId: String(session.customer || ''),
            stripeSubId: String(session.subscription || ''),
          },
        });
        await prisma.payment.create({
          data: {
            workspaceId,
            amountCents: session.amount_total || 0,
            currency: session.currency || 'usd',
            status: 'succeeded',
            provider: 'stripe',
            providerRef: session.id,
          },
        });
      }
    }

    res.json({ received: true });
  } catch (err) {
    next(err);
  }
});

billingRouter.use(requireAuth);

billingRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const [subscription, payments, invoices, memberCount, storageAgg] = await Promise.all([
        prisma.subscription.findUnique({ where: { workspaceId: req.workspace!.id } }),
        prisma.payment.findMany({
          where: { workspaceId: req.workspace!.id },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.invoice.findMany({
          where: { workspaceId: req.workspace!.id },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.workspaceMember.count({
          where: { workspaceId: req.workspace!.id, isDeactivated: false },
        }),
        prisma.fileRecord.aggregate({
          where: { workspaceId: req.workspace!.id, deletedAt: null },
          _sum: { sizeBytes: true },
        }),
      ]);

      sendSuccess(res, {
        plans: Object.values(SUBSCRIPTION_PLANS),
        subscription,
        payments,
        invoices,
        usage: {
          members: memberCount,
          storageBytes: storageAgg._sum.sizeBytes || 0,
        },
        stripeConfigured: Boolean(stripeClient),
      });
    } catch (err) {
      next(err);
    }
  }
);

billingRouter.post(
  '/change-plan',
  requireWorkspace(PERMISSIONS.BILLING_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          planId: z.enum(['free', 'starter', 'professional', 'business', 'enterprise']),
          billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
        })
        .parse(req.body);

      const plan = SUBSCRIPTION_PLANS[body.planId];

      // Paid plans require Stripe checkout when Stripe is configured; otherwise reject fake paid activation unless downgrading to free
      if (body.planId !== 'free') {
        if (!stripeClient) {
          throw new AppError(
            400,
            'PAYMENT_PROVIDER_UNCONFIGURED',
            'Paid plan upgrades require STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET to be configured for server-side payment verification.'
          );
        }

        const unitAmount =
          body.billingCycle === 'annual' ? plan.annualPriceCents * 12 : plan.monthlyPriceCents;

        const session = await stripeClient.checkout.sessions.create({
          mode: 'subscription',
          line_items: [
            {
              price_data: {
                currency: 'usd',
                product_data: { name: `Olly ${plan.name} Plan` },
                unit_amount: unitAmount,
                recurring: { interval: body.billingCycle === 'annual' ? 'year' : 'month' },
              },
              quantity: 1,
            },
          ],
          metadata: {
            workspaceId: req.workspace!.id,
            planId: body.planId,
            billingCycle: body.billingCycle,
          },
          success_url: `${env.APP_URL}/admin/billing?checkout=success`,
          cancel_url: `${env.APP_URL}/admin/billing?checkout=cancelled`,
        });

        sendSuccess(res, { checkoutUrl: session.url, sessionId: session.id });
        return;
      }

      // Downgrade to Free
      const sub = await prisma.subscription.upsert({
        where: { workspaceId: req.workspace!.id },
        update: {
          planId: 'free',
          billingCycle: body.billingCycle,
          status: 'active',
          seats: SUBSCRIPTION_PLANS.free.maxMembers,
          cancelAtPeriodEnd: false,
        },
        create: {
          workspaceId: req.workspace!.id,
          planId: 'free',
          billingCycle: body.billingCycle,
          status: 'active',
          seats: SUBSCRIPTION_PLANS.free.maxMembers,
        },
      });

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'billing.plan_changed',
        targetType: 'subscription',
        targetId: sub.id,
        details: body,
      });

      sendSuccess(res, { subscription: sub });
    } catch (err) {
      next(err);
    }
  }
);

billingRouter.post(
  '/cancel',
  requireWorkspace(PERMISSIONS.BILLING_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const sub = await prisma.subscription.update({
        where: { workspaceId: req.workspace!.id },
        data: { cancelAtPeriodEnd: true },
      });
      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'billing.cancel_requested',
        targetType: 'subscription',
        targetId: sub.id,
      });
      sendSuccess(res, sub);
    } catch (err) {
      next(err);
    }
  }
);
