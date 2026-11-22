import { z } from 'zod';
import mongoose from 'mongoose';

export const createReportSchema = z.object({
  targetType: z.enum(['project', 'user', 'feedback', 'organisation'], {
    errorMap: () => ({ message: "targetType must be one of 'project', 'user', 'feedback', 'organisation'" }),
  }),
  targetId: z
    .string({ required_error: 'targetId is required' })
    .trim()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), {
      message: 'targetId must be a valid ObjectId',
    }),
  reason: z.enum(['spam', 'unsafe', 'misleading', 'harassment', 'other'], {
    errorMap: () => ({ message: "reason must be one of 'spam', 'unsafe', 'misleading', 'harassment', 'other'" }),
  }),
  details: z
    .string()
    .max(500, 'Details cannot exceed 500 characters')
    .optional()
    .default(''),
});

export const listReportsQuerySchema = z.object({
  status: z.enum(['open', 'actioned', 'dismissed']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const actionReportSchema = z.object({
  action: z.enum(['dismiss', 'remove_content', 'suspend_user', 'warn'], {
    errorMap: () => ({
      message: "action must be one of 'dismiss', 'remove_content', 'suspend_user', 'warn'",
    }),
  }),
  note: z
    .string({ required_error: 'note is required' })
    .trim()
    .min(1, 'note cannot be empty')
    .max(1000, 'note cannot exceed 1000 characters'),
});

export const listAuditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const listLlmUsageQuerySchema = z.object({
  from: z
    .string()
    .datetime({ offset: true })
    .optional()
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}/).optional()),
  to: z
    .string()
    .datetime({ offset: true })
    .optional()
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}/).optional()),
});

export default {
  createReportSchema,
  listReportsQuerySchema,
  actionReportSchema,
  listAuditQuerySchema,
  listLlmUsageQuerySchema,
};
