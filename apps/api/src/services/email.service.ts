import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import { env } from '../config/env.js';

export interface EmailDispatchResult {
  delivered: boolean;
  mode: 'smtp' | 'dev_log' | 'smtp_error';
  previewCode?: string;
  error?: string;
}

const smtpPass =
  env.SMTP_HOST === 'smtp.gmail.com'
    ? env.SMTP_PASS.replace(/\s+/g, '')
    : env.SMTP_PASS;

const smtpFrom =
  env.SMTP_FROM === 'noreply@olly.app' && env.SMTP_USER.includes('@')
    ? `OllySpace <${env.SMTP_USER}>`
    : env.SMTP_FROM;

const transportOptions: SMTPTransport.Options | null =
  env.NODE_ENV !== 'test' && env.SMTP_HOST && env.SMTP_USER && smtpPass
    ? ({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        family: 4,
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 20000,
        auth: {
          user: env.SMTP_USER,
          pass: smtpPass,
        },
      } as SMTPTransport.Options)
    : null;

const transporter = transportOptions ? nodemailer.createTransport(transportOptions) : null;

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
      const errMsg = err instanceof Error ? err.message : 'SMTP delivery failed';
      console.error('[Email:smtp_error]', errMsg);
      return {
        delivered: false,
        mode: 'smtp_error',
        error: errMsg,
        ...(params.devCode ? { previewCode: params.devCode } : {}),
      };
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
