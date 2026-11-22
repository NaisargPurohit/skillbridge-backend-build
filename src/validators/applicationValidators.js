import { z } from 'zod';

export const applySchema = z.object({
  note: z.string().trim().max(500, 'Note cannot exceed 500 characters').optional().default(''),
  teamMembers: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid user ID')).optional().default([]),
  teamMemberIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid user ID')).optional(),
  // Any extra fields like status, boosted, stakeCoins are stripped/ignored
}).strip();

export const patchApplicationSchema = z.object({
  action: z.enum(['select', 'reject'], {
    errorMap: () => ({ message: "Action must be either 'select' or 'reject'" }),
  }),
}).strip();

export default {
  applySchema,
  patchApplicationSchema,
};
