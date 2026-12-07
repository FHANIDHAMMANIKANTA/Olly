import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 4000),
  APP_NAME: process.env.APP_NAME || 'OllySpace',
  APP_URL: process.env.APP_URL || 'http://localhost:5173',
  API_URL:
    process.env.API_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:4000',
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',
  DATABASE_URL: process.env.DATABASE_URL || 'file:./dev.db',
  REDIS_URL: process.env.REDIS_URL || '',
  JWT_ACCESS_SECRET:
    process.env.JWT_ACCESS_SECRET || 'dev-only-access-secret-change-in-production-32chars',
  JWT_REFRESH_SECRET:
    process.env.JWT_REFRESH_SECRET || 'dev-only-refresh-secret-change-in-production-32chars',
  JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  COOKIE_SECURE: process.env.COOKIE_SECURE === 'true',
  CSRF_SECRET: process.env.CSRF_SECRET || 'dev-only-csrf-secret-change-in-prod',
  ENCRYPTION_KEY:
    process.env.ENCRYPTION_KEY ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || 'noreply@olly.app',
  MAX_FILE_SIZE_MB: Number(process.env.MAX_FILE_SIZE_MB || 25),
  LOCAL_UPLOAD_DIR: process.env.LOCAL_UPLOAD_DIR || './storage/uploads',
  S3_BUCKET: process.env.S3_BUCKET || '',
  S3_REGION: process.env.S3_REGION || 'us-east-1',
  S3_ENDPOINT: process.env.S3_ENDPOINT || '',
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID || '',
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY || '',
  STUN_URLS: (process.env.STUN_URLS || 'stun:stun.l.google.com:19302').split(','),
  TURN_URL: process.env.TURN_URL || '',
  TURN_USERNAME: process.env.TURN_USERNAME || '',
  TURN_CREDENTIAL: process.env.TURN_CREDENTIAL || '',
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || '',
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET || '',
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
  AI_MODEL: process.env.AI_MODEL || 'gemini-2.5-flash',
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  MICROSOFT_CLIENT_ID: process.env.MICROSOFT_CLIENT_ID || '',
  MICROSOFT_CLIENT_SECRET: process.env.MICROSOFT_CLIENT_SECRET || '',
  GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID || '',
  GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET || '',
  GITLAB_CLIENT_ID: process.env.GITLAB_CLIENT_ID || '',
  GITLAB_CLIENT_SECRET: process.env.GITLAB_CLIENT_SECRET || '',
  JIRA_CLIENT_ID: process.env.JIRA_CLIENT_ID || '',
  JIRA_CLIENT_SECRET: process.env.JIRA_CLIENT_SECRET || '',
  NOTION_CLIENT_ID: process.env.NOTION_CLIENT_ID || '',
  NOTION_CLIENT_SECRET: process.env.NOTION_CLIENT_SECRET || '',
  FIGMA_CLIENT_ID: process.env.FIGMA_CLIENT_ID || '',
  FIGMA_CLIENT_SECRET: process.env.FIGMA_CLIENT_SECRET || '',
  SUPABASE_URL: process.env.SUPABASE_URL || '',
  SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY || '',
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY || '',
  SUPABASE_JWKS_URL: process.env.SUPABASE_JWKS_URL || '',
};

if (
  env.NODE_ENV === 'production' &&
  (env.JWT_ACCESS_SECRET.startsWith('dev-only') ||
    env.JWT_REFRESH_SECRET.startsWith('dev-only'))
) {
  throw new Error('Production JWT secrets must be configured via environment variables.');
}

export function getAllowedCorsOrigins(): string[] {
  const raw = [env.APP_URL, ...env.CORS_ORIGIN.split(',')];
  const origins = new Set<string>();
  for (const entry of raw) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      origins.add(new URL(trimmed).origin);
    } catch {
      origins.add(trimmed.replace(/\/$/, ''));
    }
  }
  return Array.from(origins);
}
