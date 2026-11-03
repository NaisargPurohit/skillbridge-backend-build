import { z } from 'zod';

const linkItemSchema = z.object({
  label: z.string({ required_error: 'Link label is required' }).trim().min(1, 'Link label is required').max(100, 'Link label cannot exceed 100 characters'),
  url: z
    .string({ required_error: 'Link URL is required' })
    .trim()
    .refine(
      (val) => {
        try {
          const parsed = new URL(val);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'Link URL must use http or https protocol' }
    ),
});

export const submitWorkSchema = z.object({
  links: z
    .array(linkItemSchema, { required_error: 'Links are required' })
    .min(1, 'Submissions must contain between 1 and 5 links')
    .max(5, 'Submissions must contain between 1 and 5 links'),
  note: z.string().trim().max(500, 'Note cannot exceed 500 characters').optional().default(''),
}).strip();

export const patchSubmissionSchema = z
  .object({
    action: z.enum(['accept', 'request_revision'], {
      errorMap: () => ({ message: "Action must be either 'accept' or 'request_revision'" }),
    }),
    comment: z.string().trim().max(500, 'Comment cannot exceed 500 characters').optional().default(''),
  })
  .strip()
  .refine(
    (data) => {
      if (data.action === 'request_revision') {
        return Boolean(data.comment && data.comment.trim().length > 0);
      }
      return true;
    },
    {
      message: 'Comment is required when requesting a revision',
      path: ['comment'],
    }
  );

export default {
  submitWorkSchema,
  patchSubmissionSchema,
};

