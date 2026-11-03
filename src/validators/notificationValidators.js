import { z } from 'zod';

export const listNotificationQuerySchema = z.object({
  unread: z
    .preprocess((val) => {
      if (val === '1' || val === 'true' || val === true) return true;
      if (val === '0' || val === 'false' || val === false) return false;
      return val;
    }, z.boolean())
    .optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(50).optional(),
}).strip();

export const notificationIdParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid notification ID'),
}).strip();

export default {
  listNotificationQuerySchema,
  notificationIdParamSchema,
};
