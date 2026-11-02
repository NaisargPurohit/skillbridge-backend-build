import { z } from 'zod';

const orgTypeEnum = z.enum(['department', 'club', 'ngo', 'other'], {
  errorMap: () => ({ message: "Organisation type must be one of 'department', 'club', 'ngo', or 'other'" }),
});

const orgStatusEnum = z.enum(['pending', 'verified', 'rejected'], {
  errorMap: () => ({ message: "Status must be one of 'pending', 'verified', or 'rejected'" }),
});

const websiteValidator = z
  .string()
  .trim()
  .url('Website must be a valid URL')
  .optional()
  .or(z.literal(''))
  .nullable();

export const createOrgSchema = z.object({
  name: z
    .string({ required_error: 'Organisation name is required' })
    .trim()
    .min(2, 'Organisation name must be at least 2 characters long')
    .max(100, 'Organisation name cannot exceed 100 characters'),
  type: orgTypeEnum,
  description: z
    .string()
    .trim()
    .max(600, 'Description cannot exceed 600 characters')
    .optional()
    .default(''),
  contactEmail: z
    .string({ required_error: 'Contact email is required' })
    .trim()
    .email('Invalid contact email address'),
  website: websiteValidator,
});

export const updateOrgSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Organisation name must be at least 2 characters long')
    .max(100, 'Organisation name cannot exceed 100 characters')
    .optional(),
  type: orgTypeEnum.optional(),
  description: z
    .string()
    .trim()
    .max(600, 'Description cannot exceed 600 characters')
    .optional(),
  contactEmail: z
    .string()
    .trim()
    .email('Invalid contact email address')
    .optional(),
  website: websiteValidator,
});

export const verifyOrgSchema = z
  .object({
    decision: z.enum(['approve', 'reject'], {
      errorMap: () => ({ message: "Decision must be 'approve' or 'reject'" }),
    }),
    reason: z.string().trim().optional(),
  })
  .refine(
    (data) => {
      if (data.decision === 'reject') {
        return typeof data.reason === 'string' && data.reason.trim().length > 0;
      }
      return true;
    },
    {
      message: 'A reason is required when rejecting an organisation',
      path: ['reason'],
    }
  );

export const listOrgsQuerySchema = z.object({
  status: orgStatusEnum.optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().optional(),
});

export default {
  createOrgSchema,
  updateOrgSchema,
  verifyOrgSchema,
  listOrgsQuerySchema,
};

