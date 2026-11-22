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

export const proposalSchema = z.object({
  projectId: z.string({ required_error: 'Project ID is required' }).min(1, 'Project ID cannot be empty'),
  providerOverride: z.any().optional(),
});

export const scopeCardSchema = z.object({
  text: z
    .string({ required_error: 'Text is required' })
    .trim()
    .min(1, 'Text cannot be empty')
    .max(2000, 'Text cannot exceed 2000 characters'),
  providerOverride: z.any().optional(),
});

export const roadmapSchema = z.object({
  providerOverride: z.any().optional(),
}).optional();

export const resumeSchema = z.object({
  style: z.enum(['resume', 'linkedin'], {
    required_error: 'Style is required and must be resume or linkedin',
    invalid_type_error: 'Style must be either resume or linkedin',
  }),
  providerOverride: z.any().optional(),
});

export default {
  chatSchema,
  proposalSchema,
  scopeCardSchema,
  roadmapSchema,
  resumeSchema,
};
