import { z } from 'zod';

export const analyticsQuerySchema = z.object({
  months: z
    .preprocess((val) => (val !== undefined ? Number(val) : 6), z.number().int().min(1).max(12))
    .default(6),
});

export default {
  analyticsQuerySchema,
};
