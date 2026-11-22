import { z } from 'zod';

export const purchasePassSchema = z.object({
  plan: z.enum(['7d', '30d'], {
    errorMap: () => ({ message: 'Plan must be either 7d or 30d' }),
  }),
});

export default {
  purchasePassSchema,
};
