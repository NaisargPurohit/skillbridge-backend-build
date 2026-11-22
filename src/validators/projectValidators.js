import { z } from 'zod';
import { isValidSkillSlug } from '../config/skills.js';
import { now } from '../utils/time.js';

const skillItemSchema = z.object({
  name: z.string({ required_error: 'Skill name is required' }).trim().refine(isValidSkillSlug, {
    message: 'Skill name must be from the controlled vocabulary',
  }),
  level: z
    .number({ required_error: 'Skill level is required' })
    .int('Skill level must be an integer')
    .min(1, 'Skill level must be at least 1')
    .max(5, 'Skill level cannot exceed 5'),
  weight: z
    .number()
    .int('Skill weight must be an integer')
    .min(1, 'Skill weight must be at least 1')
    .max(3, 'Skill weight cannot exceed 3')
    .optional()
    .default(1),
});

/**
 * Draft Schema - allows partial Scope Clarity Card fields.
 * If compensation is set to 'paid', amountInr must be positive.
 */
export const draftProjectSchema = z
  .object({
    status: z.string().optional(), // Accepted but ignored by the service
    isUrgent: z.boolean().optional(),
    teamSize: z.number().int().min(1).max(3).optional(),
    title: z.string().trim().max(100, 'Title cannot exceed 100 characters').optional(),
    summary: z.string().trim().max(400, 'Summary cannot exceed 400 characters').optional(),
    deliverable: z.string().trim().max(300, 'Deliverable cannot exceed 300 characters').optional(),
    acceptanceCriteria: z.array(z.string().trim().min(1)).max(5, 'Acceptance criteria cannot exceed 5 items').optional(),
    criteria: z.array(z.string().trim().min(1)).max(5).optional(), // Alias
    skills: z.array(skillItemSchema).max(6, 'Cannot specify more than 6 skills').optional(),
    effortHours: z.number().int().min(1).max(40).optional().nullable(),
    dueDate: z.coerce.date().optional().nullable(),
    compensation: z.enum(['paid', 'volunteer']).optional(),
    amountInr: z.number().positive('amountInr must be positive').optional().nullable(),
    revisionLimit: z.number().int().min(0).max(3).optional(),
    sdgTags: z.array(z.number().int().min(1).max(17)).optional(),
    isGreen: z.boolean().optional(),
    supervisorNote: z.string().trim().max(200).optional(),
    scopeCard: z
      .object({
        title: z.string().trim().max(100).optional(),
        summary: z.string().trim().max(400).optional(),
        deliverable: z.string().trim().max(300).optional(),
        acceptanceCriteria: z.array(z.string().trim().min(1)).max(5).optional(),
        criteria: z.array(z.string().trim().min(1)).max(5).optional(),
        skills: z.array(skillItemSchema).max(6).optional(),
        effortHours: z.number().int().min(1).max(40).optional().nullable(),
        dueDate: z.coerce.date().optional().nullable(),
        compensation: z.enum(['paid', 'volunteer']).optional(),
        amountInr: z.number().positive('amountInr must be positive').optional().nullable(),
        revisionLimit: z.number().int().min(0).max(3).optional(),
        sdgTags: z.array(z.number().int().min(1).max(17)).optional(),
        isGreen: z.boolean().optional(),
        supervisorNote: z.string().trim().max(200).optional(),
        teamSize: z.number().int().min(1).max(3).optional(),
      })
      .optional(),
  })
  .refine(
    (data) => {
      const comp = data.scopeCard?.compensation || data.compensation;
      const amt =
        data.scopeCard?.amountInr !== undefined ? data.scopeCard.amountInr : data.amountInr;
      if (comp === 'paid') {
        return typeof amt === 'number' && amt > 0;
      }
      return true;
    },
    {
      message: 'amountInr is required and must be positive when compensation is paid',
      path: ['amountInr'],
    }
  );

/**
 * Strict Publish Schema - enforces complete and valid Scope Clarity Card.
 * Due date must be at least 2 days in the future.
 */
export const strictPublishSchema = z
  .object({
    title: z
      .string({ required_error: 'Title is required' })
      .trim()
      .min(1, 'Title is required')
      .max(100, 'Title cannot exceed 100 characters'),
    summary: z
      .string({ required_error: 'Summary is required' })
      .trim()
      .min(1, 'Summary is required')
      .max(400, 'Summary cannot exceed 400 characters'),
    deliverable: z
      .string({ required_error: 'Deliverable is required' })
      .trim()
      .min(1, 'Deliverable is required')
      .max(300, 'Deliverable cannot exceed 300 characters'),
    acceptanceCriteria: z
      .array(z.string().trim().min(1, 'Criteria item cannot be empty'), {
        required_error: 'Acceptance criteria is required',
      })
      .min(2, 'Acceptance criteria must have between 2 and 5 items')
      .max(5, 'Acceptance criteria must have between 2 and 5 items'),
    skills: z
      .array(skillItemSchema, { required_error: 'Skills are required' })
      .min(1, 'At least 1 skill is required')
      .max(6, 'Cannot specify more than 6 skills'),
    effortHours: z
      .number({ required_error: 'Effort hours is required' })
      .int('Effort hours must be an integer')
      .min(1, 'Effort hours must be between 1 and 40')
      .max(40, 'Effort hours must be between 1 and 40'),
    dueDate: z
      .coerce
      .date({ required_error: 'Due date is required' })
      .refine(
        (d) => {
          if (!d || isNaN(d.getTime())) return false;
          // Due date must be at least 2 days in the future (allowing slight 1s jitter)
          const minAllowed = now().getTime() + 2 * 24 * 60 * 60 * 1000 - 1000;
          return d.getTime() >= minAllowed;
        },
        { message: 'dueDate must be at least 2 days in the future' }
      ),
    compensation: z.enum(['paid', 'volunteer'], {
      required_error: 'Compensation is required',
    }),
    amountInr: z.number().positive('amountInr must be positive').optional().nullable(),
    revisionLimit: z.number().int().min(0).max(3).optional().default(2),
    sdgTags: z.array(z.number().int().min(1).max(17)).optional().default([]),
    isGreen: z.boolean().optional().default(false),
    supervisorNote: z.string().trim().max(200).optional().default(''),
    teamSize: z.number().int().min(1).max(3).optional().default(1),
  })
  .refine(
    (data) => {
      if (data.compensation === 'paid') {
        return typeof data.amountInr === 'number' && data.amountInr > 0;
      }
      return true;
    },
    {
      message: 'amountInr is required and must be positive when compensation is paid',
      path: ['amountInr'],
    }
  );

/**
 * Update schema for Published projects with zero applications.
 * Only summary, deliverable, and acceptanceCriteria can be updated.
 */
export const updatePublishedProjectSchema = z.object({
  status: z.string().optional(), // Accepted but ignored
  summary: z
    .string()
    .trim()
    .min(1, 'Summary cannot be empty')
    .max(400, 'Summary cannot exceed 400 characters')
    .optional(),
  deliverable: z
    .string()
    .trim()
    .min(1, 'Deliverable cannot be empty')
    .max(300, 'Deliverable cannot exceed 300 characters')
    .optional(),
  acceptanceCriteria: z
    .array(z.string().trim().min(1, 'Criteria item cannot be empty'))
    .min(2, 'Acceptance criteria must have between 2 and 5 items')
    .max(5, 'Acceptance criteria must have between 2 and 5 items')
    .optional(),
  criteria: z
    .array(z.string().trim().min(1, 'Criteria item cannot be empty'))
    .min(2, 'Acceptance criteria must have between 2 and 5 items')
    .max(5, 'Acceptance criteria must have between 2 and 5 items')
    .optional(),
  scopeCard: z
    .object({
      summary: z
        .string()
        .trim()
        .min(1, 'Summary cannot be empty')
        .max(400, 'Summary cannot exceed 400 characters')
        .optional(),
      deliverable: z
        .string()
        .trim()
        .min(1, 'Deliverable cannot be empty')
        .max(300, 'Deliverable cannot exceed 300 characters')
        .optional(),
      acceptanceCriteria: z
        .array(z.string().trim().min(1, 'Criteria item cannot be empty'))
        .min(2, 'Acceptance criteria must have between 2 and 5 items')
        .max(5, 'Acceptance criteria must have between 2 and 5 items')
        .optional(),
      criteria: z
        .array(z.string().trim().min(1, 'Criteria item cannot be empty'))
        .min(2, 'Acceptance criteria must have between 2 and 5 items')
        .max(5, 'Acceptance criteria must have between 2 and 5 items')
        .optional(),
    })
    .optional(),
});

/**
 * Search and filter query schema for GET /api/projects.
 * Validates search filters and pagination bounds; strips unknown parameters.
 */
export const projectSearchQuerySchema = z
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
    sort: z.enum(['newest', 'due', 'effort', 'relevance']).optional().default('newest'),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .optional()
      .default(20)
      .transform((val) => Math.min(val, 50)),
  })
  .refine(
    (data) => {
      if (data.effortMin !== undefined && data.effortMax !== undefined) {
        return data.effortMin <= data.effortMax;
      }
      return true;
    },
    {
      message: 'effortMin cannot be greater than effortMax',
      path: ['effortMin'],
    }
  );

export default {
  draftProjectSchema,
  strictPublishSchema,
  updatePublishedProjectSchema,
  projectSearchQuerySchema,
};
