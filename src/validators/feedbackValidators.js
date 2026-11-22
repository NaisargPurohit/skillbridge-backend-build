import { z } from 'zod';
import { FEEDBACK_TAGS } from '../config/feedbackTags.js';

export const submitFeedbackSchema = z.object({
  toUserId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid user ID').optional(),
  ratings: z
    .record(z.string(), z.number().int({ message: 'Rating values must be integers' }).min(1, 'Rating must be at least 1').max(5, 'Rating cannot exceed 5'))
    .refine((obj) => Object.keys(obj).length > 0, {
      message: 'Ratings object cannot be empty',
    }),
  tags: z
    .array(
      z.string().refine((t) => FEEDBACK_TAGS.includes(t), {
        message: 'Invalid feedback tag',
      })
    )
    .max(5, 'Cannot have more than 5 tags')
    .refine((arr) => new Set(arr).size === arr.length, {
      message: 'Duplicate feedback tags are not allowed',
    })
    .default([]),
  comment: z
    .string()
    .max(500, 'Comment cannot exceed 500 characters')
    .optional()
    .default(''),
});

export default {
  submitFeedbackSchema,
};
