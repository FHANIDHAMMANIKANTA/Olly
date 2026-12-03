import { Router } from 'express';
import multer from 'multer';
import { PERMISSIONS, SUBSCRIPTION_PLANS } from '@olly/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import {
  categorizeMimeType,
  deleteStoredObject,
  readStoredObject,
  saveUploadedObject,
  validateFileUpload,
} from '../services/storage.service.js';
import { dispatchWorkflowEvent } from '../services/workflow.service.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const filesRouter = Router();
filesRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_FILE_SIZE_MB * 1024 * 1024, files: 10 },
});

filesRouter.post(
  '/upload',
  requireWorkspace(PERMISSIONS.FILES_UPLOAD),
  upload.array('files', 10),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        throw new AppError(400, 'NO_FILES', 'Please select at least one file to upload');
      }

      // Check subscription storage quota
      const [sub, usage] = await Promise.all([
        prisma.subscription.findUnique({ where: { workspaceId: req.workspace!.id } }),
        prisma.fileRecord.aggregate({
          where: { workspaceId: req.workspace!.id, deletedAt: null },
          _sum: { sizeBytes: true },
        }),
      ]);
      const plan =
        SUBSCRIPTION_PLANS[(sub?.planId as keyof typeof SUBSCRIPTION_PLANS) || 'free'] ||
        SUBSCRIPTION_PLANS.free;
      const incomingBytes = files.reduce((acc, f) => acc + f.size, 0);
      const currentBytes = usage._sum.sizeBytes || 0;
      if (plan.maxStorageMb !== -1 && currentBytes + incomingBytes > plan.maxStorageMb * 1024 * 1024) {
        throw new AppError(403, 'STORAGE_QUOTA_EXCEEDED', 'Workspace storage limit reached');
      }

      const channelId = (req.body.channelId as string) || null;
      const createdRecords = [];

      for (const file of files) {
        validateFileUpload(file);
        const stored = await saveUploadedObject({
          workspaceId: req.workspace!.id,
          originalName: file.originalname,
          mimeType: file.mimetype,
          buffer: file.buffer,
        });

        const record = await prisma.fileRecord.create({
          data: {
            workspaceId: req.workspace!.id,
            uploaderId: req.user!.id,
            channelId,
            originalName: file.originalname,
            mimeType: file.mimetype,
            sizeBytes: file.size,
            storageProvider: stored.storageProvider,
            storageKey: stored.storageKey,
            checksumSha256: stored.checksumSha256,
            category: categorizeMimeType(file.mimetype),
            versions: {
              create: {
                versionNumber: 1,
                storageKey: stored.storageKey,
                sizeBytes: file.size,
                uploadedById: req.user!.id,
              },
            },
          },
          include: {
            uploader: { select: { id: true, fullName: true, avatarUrl: true } },
            channel: { select: { id: true, name: true } },
          },
        });

        createdRecords.push(record);
        await dispatchWorkflowEvent({
          workspaceId: req.workspace!.id,
          triggerType: 'file_uploaded',
          payload: { fileId: record.id, fileName: record.originalName, channelId },
        });
      }

      sendSuccess(res, createdRecords, 201);
    } catch (err) {
      next(err);
    }
  }
);

filesRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const category = req.query.category as string | undefined;
      const channelId = req.query.channelId as string | undefined;
      const q = (req.query.q as string | undefined)?.trim();

      const files = await prisma.fileRecord.findMany({
        where: {
          workspaceId: req.workspace!.id,
          deletedAt: null,
          ...(category ? { category } : {}),
          ...(channelId ? { channelId } : {}),
          ...(q ? { originalName: { contains: q } } : {}),
        },
        include: {
          uploader: { select: { id: true, fullName: true, avatarUrl: true } },
          channel: { select: { id: true, name: true } },
          versions: { orderBy: { versionNumber: 'desc' } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

      const stats = await prisma.fileRecord.aggregate({
        where: { workspaceId: req.workspace!.id, deletedAt: null },
        _sum: { sizeBytes: true },
        _count: { id: true },
      });

      sendSuccess(res, {
        files,
        totalBytes: stats._sum.sizeBytes || 0,
        totalCount: stats._count.id,
      });
    } catch (err) {
      next(err);
    }
  }
);

filesRouter.get(
  '/:fileId/download',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const file = await prisma.fileRecord.findFirst({
        where: { id: p(req.params.fileId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!file) throw new AppError(404, 'FILE_NOT_FOUND', 'File not found');

      const buffer = await readStoredObject(file.storageProvider, file.storageKey);
      const inline = req.query.inline === 'true';
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(file.originalName)}"`
      );
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

filesRouter.delete(
  '/:fileId',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const file = await prisma.fileRecord.findFirst({
        where: { id: p(req.params.fileId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!file) throw new AppError(404, 'FILE_NOT_FOUND', 'File not found');

      const canDelete =
        file.uploaderId === req.user!.id ||
        req.workspace!.permissions.has(PERMISSIONS.FILES_DELETE_ANY);
      if (!canDelete) {
        throw new AppError(403, 'FORBIDDEN', 'Cannot delete this file');
      }

      await prisma.fileRecord.update({
        where: { id: file.id },
        data: { deletedAt: new Date() },
      });
      await deleteStoredObject(file.storageProvider, file.storageKey);
      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  }
);
