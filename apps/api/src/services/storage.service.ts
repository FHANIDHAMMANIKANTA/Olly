import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { ALLOWED_MIME_TYPES } from '@olly/shared';
import { env } from '../config/env.js';
import { AppError } from '../utils/response.js';

const s3Client =
  env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
    ? new S3Client({
        region: env.S3_REGION,
        ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT, forcePathStyle: true } : {}),
        credentials: {
          accessKeyId: env.S3_ACCESS_KEY_ID,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        },
      })
    : null;

export function categorizeMimeType(mimeType: string): string {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.includes('zip')) return 'archive';
  return 'document';
}

export function validateFileUpload(file: Express.Multer.File): void {
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    throw new AppError(400, 'UNSUPPORTED_FILE_TYPE', `File type ${file.mimetype} is not allowed`);
  }
  const maxBytes = env.MAX_FILE_SIZE_MB * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new AppError(
      400,
      'FILE_TOO_LARGE',
      `File size exceeds maximum limit of ${env.MAX_FILE_SIZE_MB} MB`
    );
  }
  // Reject executable signatures (MZ / ELF / shebang) disguised as allowed MIME types
  if (file.buffer.length >= 2) {
    const header = file.buffer.subarray(0, 4);
    if (header[0] === 0x4d && header[1] === 0x5a) {
      throw new AppError(400, 'BLOCKED_EXECUTABLE', 'Executable binaries are not permitted');
    }
    if (header[0] === 0x7f && header[1] === 0x45 && header[2] === 0x4c && header[3] === 0x46) {
      throw new AppError(400, 'BLOCKED_EXECUTABLE', 'Executable binaries are not permitted');
    }
  }
}

export async function saveUploadedObject(params: {
  workspaceId: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<{ storageProvider: 's3' | 'local'; storageKey: string; checksumSha256: string }> {
  const safeName = params.originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storageKey = `${params.workspaceId}/${Date.now()}-${crypto.randomUUID()}-${safeName}`;
  const checksumSha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  if (s3Client && env.S3_BUCKET) {
    await s3Client.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: storageKey,
        Body: params.buffer,
        ContentType: params.mimeType,
      })
    );
    return { storageProvider: 's3', storageKey, checksumSha256 };
  }

  const fullPath = path.resolve(env.LOCAL_UPLOAD_DIR, storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, params.buffer);
  return { storageProvider: 'local', storageKey, checksumSha256 };
}

export async function readStoredObject(
  storageProvider: string,
  storageKey: string
): Promise<Buffer> {
  if (storageProvider === 's3' && s3Client && env.S3_BUCKET) {
    const resp = await s3Client.send(
      new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: storageKey })
    );
    if (!resp.Body) throw new AppError(404, 'FILE_NOT_FOUND', 'File content unavailable');
    const chunks: Uint8Array[] = [];
    for await (const chunk of resp.Body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  const fullPath = path.resolve(env.LOCAL_UPLOAD_DIR, storageKey);
  return fs.readFile(fullPath);
}

export async function deleteStoredObject(
  storageProvider: string,
  storageKey: string
): Promise<void> {
  if (storageProvider === 's3' && s3Client && env.S3_BUCKET) {
    await s3Client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: storageKey }));
    return;
  }
  const fullPath = path.resolve(env.LOCAL_UPLOAD_DIR, storageKey);
  await fs.unlink(fullPath).catch(() => {});
}
