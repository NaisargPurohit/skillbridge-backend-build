import { z } from 'zod';

export const chatSchema = z.object({
  sessionId: z.string().optional(),
  message: z
    .string({ required_error: 'Message is required' })
    .trim()
    .min(1, 'Message cannot be empty')
    .max(500, 'Message cannot exceed 500 characters'),
  providerOverride: z.any().optional(),
});

export default {
  chatSchema,
};
