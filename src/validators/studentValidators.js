import { z } from 'zod';
import { isValidSkillSlug } from '../config/skills.js';

export const isValidHttpUrl = (val) => {
  if (typeof val !== 'string') return false;
  try {
    const url = new URL(val);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

export const skillsQuerySchema = z.object({
  q: z.string().trim().optional(),
  category: z.string().trim().optional(),
});

export const studentSkillItemSchema = z.object({
  name: z
    .string({ required_error: 'Skill name is required' })
    .trim()
    .min(1, 'Skill name cannot be empty')
    .refine((slug) => isValidSkillSlug(slug), {
      message: 'Skill must be from the controlled vocabulary',
    }),
  level: z
    .number({ required_error: 'Skill level is required' })
    .int('Skill level must be an integer between 1 and 5')
    .min(1, 'Skill level must be at least 1')
    .max(5, 'Skill level cannot exceed 5'),
});

export const studentLinkItemSchema = z.object({
  label: z
    .string({ required_error: 'Link label is required' })
    .trim()
    .min(1, 'Link label cannot be empty')
    .max(100, 'Link label cannot exceed 100 characters'),
  url: z
    .string({ required_error: 'Link URL is required' })
    .trim()
    .refine(isValidHttpUrl, {
      message: 'Link URL must use http or https protocol',
    }),
});

export const updateStudentProfileSchema = z.object({
  bio: z
    .string()
    .trim()
    .max(500, 'Bio cannot exceed 500 characters')
    .optional(),
  skills: z
    .array(studentSkillItemSchema)
    .max(15, 'Cannot have more than 15 skills')
    .refine(
      (skills) => {
        const names = skills.map((s) => s.name);
        return new Set(names).size === names.length;
      },
      { message: 'Duplicate skills are not allowed' }
    )
    .optional(),
  interests: z
    .array(z.string().trim().min(1, 'Interest cannot be empty').max(100))
    .max(10, 'Cannot have more than 10 interests')
    .optional(),
  sdgInterests: z
    .array(
      z
        .number()
        .int('SDG interest must be an integer')
        .min(1, 'SDG interest must be between 1 and 17')
        .max(17, 'SDG interest must be between 1 and 17')
    )
    .max(17, 'Cannot have more than 17 SDG interests')
    .refine(
      (sdgs) => new Set(sdgs).size === sdgs.length,
      { message: 'Duplicate SDG interests are not allowed' }
    )
    .optional(),
  weeklyHours: z
    .number()
    .min(0, 'Weekly hours cannot be negative')
    .max(40, 'Weekly hours cannot exceed 40')
    .optional(),
  links: z
    .array(studentLinkItemSchema)
    .max(5, 'Cannot have more than 5 links')
    .optional(),
  name: z.string().trim().min(2, 'Name must be at least 2 characters long').max(100).optional(),
  college: z.string().trim().max(100).optional(),
});

export const updateVisibilitySchema = z
  .object({
    hidden: z.boolean().optional(),
    passportVisible: z.boolean().optional(),
  })
  .refine(
    (data) => data.hidden !== undefined || data.passportVisible !== undefined,
    {
      message: 'At least one of hidden or passportVisible must be provided',
    }
  );

export const getStudentProfileQuerySchema = z.object({
  source: z.enum(['search', 'direct', 'application']).optional(),
});

export default {
  skillsQuerySchema,
  updateStudentProfileSchema,
  updateVisibilitySchema,
  getStudentProfileQuerySchema,
};
