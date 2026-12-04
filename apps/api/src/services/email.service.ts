import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

export interface EmailDispatchResult {
  delivered: boolean;
  mode: 'smtp' | 'dev_log';
  previewCode?: string;
}

const smtpPass =
  env.SMTP_HOST === 'smtp.gmail.com'
    ? env.SMTP_PASS.replace(/\s+/g, '')
    : env.SMTP_PASS;

const smtpFrom =
  env.SMTP_FROM === 'noreply@olly.app' && env.SMTP_USER.includes('@')
    ? `Olly <${env.SMTP_USER}>`
    : env.SMTP_FROM;

const transporter =
  env.NODE_ENV !== 'test' && env.SMTP_HOST && env.SMTP_USER && smtpPass
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth: {
          user: env.SMTP_USER,
          pass: smtpPass,
        },
      })
    : null;

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(transporter);
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  devCode?: string;
}): Promise<EmailDispatchResult> {
  if (transporter) {
    try {
      await transporter.sendMail({
        from: smtpFrom,
        to: params.to,
        subject: params.subject,
        html: params.html,
        text: params.text,
      });
      return { delivered: true, mode: 'smtp' };
    } catch (err) {
      console.error('[Email:smtp_error]', err);
    }
  }

  // Without SMTP credentials configured, log cleanly and surface previewCode so verification remains usable
  if (env.NODE_ENV !== 'test') {
    console.info(
      `[Email:dev_log] To=${params.to} | Subject="${params.subject}" | ${params.text}`
    );
  }
  return {
    delivered: false,
    mode: 'dev_log',
    ...(params.devCode ? { previewCode: params.devCode } : {}),
  };
}
