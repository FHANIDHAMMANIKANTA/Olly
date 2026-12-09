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

export function buildOtpEmailHtml(title: string, intro: string, otp: string): string {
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
