import { z } from 'zod';

export const walletHistoryQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(50).optional().default(20),
});

export default {
  walletHistoryQuerySchema,
};
