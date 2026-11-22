import { z } from 'zod';

export const savedSearchFilterSchema = z
  .object({
    q: z.string().trim().optional(),
    skill: z.string().trim().optional(),
    effortMin: z.coerce
      .number()
      .int('effortMin must be an integer')
      .min(1, 'effortMin must be at least 1')
      .max(40, 'effortMin cannot exceed 40')
      .optional(),
    effortMax: z.coerce
      .number()
      .int('effortMax must be an integer')
      .min(1, 'effortMax must be at least 1')
      .max(40, 'effortMax cannot exceed 40')
      .optional(),
    dueBefore: z.coerce.date().optional(),
    comp: z.enum(['paid', 'volunteer']).optional(),
    green: z
      .preprocess((val) => {
        if (typeof val === 'string') {
          const lower = val.toLowerCase().trim();
          if (lower === 'true') return true;
          if (lower === 'false') return false;
        }
        return val;
      }, z.boolean().optional()),
    sdg: z.string().trim().optional(),
  })
  .strict();

export const createSavedSearchSchema = z.object({
  name: z
    .string({ required_error: 'Name is required' })
    .trim()
    .min(1, 'Name is required')
    .max(50, 'Name cannot exceed 50 characters'),
  filters: savedSearchFilterSchema.default({}),
  alertsEnabled: z.boolean().optional().default(true),
});

export const patchSavedSearchSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  filters: savedSearchFilterSchema.optional(),
  alertsEnabled: z.boolean().optional(),
});

export default {
  savedSearchFilterSchema,
  createSavedSearchSchema,
  patchSavedSearchSchema,
};
