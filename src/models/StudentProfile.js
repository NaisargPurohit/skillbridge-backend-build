import mongoose from 'mongoose';
import { isValidSkillSlug } from '../config/skills.js';

const studentSkillSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Skill name is required'],
      trim: true,
      validate: {
        validator: (slug) => isValidSkillSlug(slug),
        message: 'Skill "{VALUE}" is not in the controlled vocabulary',
      },
    },
    level: {
      type: Number,
      required: [true, 'Skill level is required'],
      min: [1, 'Skill level must be at least 1'],
      max: [5, 'Skill level cannot exceed 5'],
      validate: {
        validator: Number.isInteger,
        message: 'Skill level must be an integer between 1 and 5',
      },
    },
  },
  { _id: false }
);

const studentLinkSchema = new mongoose.Schema(
  {
    label: {
      type: String,
      required: [true, 'Link label is required'],
      trim: true,
      maxlength: [100, 'Link label cannot exceed 100 characters'],
    },
    url: {
      type: String,
      required: [true, 'Link URL is required'],
      trim: true,
      validate: {
        validator: (v) => {
          if (!v) return false;
          try {
            const parsed = new URL(v);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
          } catch {
            return false;
          }
        },
        message: 'Link URL must use http or https protocol',
      },
    },
  },
  { _id: false }
);

const studentProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      unique: true,
      index: true,
    },
    bio: {
      type: String,
      maxlength: [500, 'Bio cannot exceed 500 characters'],
      default: '',
      trim: true,
    },
    skills: {
      type: [studentSkillSchema],
      default: [],
      validate: [
        {
          validator: (arr) => arr.length <= 15,
          message: 'Cannot have more than 15 skills',
        },
        {
          validator: (arr) => {
            const names = arr.map((s) => s.name);
            return new Set(names).size === names.length;
          },
          message: 'Duplicate skills are not allowed',
        },
      ],
    },
    interests: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 10,
        message: 'Cannot have more than 10 interests',
      },
    },
    sdgInterests: {
      type: [Number],
      default: [],
      validate: {
        validator: (arr) =>
          arr.every((n) => Number.isInteger(n) && n >= 1 && n <= 17),
        message: 'SDG interests must be integers between 1 and 17',
      },
    },
    weeklyHours: {
      type: Number,
      min: [0, 'Weekly hours cannot be negative'],
      max: [40, 'Weekly hours cannot exceed 40'],
      default: 0,
    },
    links: {
      type: [studentLinkSchema],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 5,
        message: 'Cannot have more than 5 links',
      },
    },
    passportVisible: {
      type: Boolean,
      default: false,
    },
    profileCompletedAwarded: {
      type: Boolean,
      default: false,
      index: true,
    },
    ratingAvg: {
      type: Number,
      default: 0,
      min: [0, 'Rating average cannot be negative'],
      max: [5, 'Rating average cannot exceed 5'],
    },
    ratingCount: {
      type: Number,
      default: 0,
      min: [0, 'Rating count cannot be negative'],
    },
    onTimeRate: {
      type: Number,
      default: 0,
      min: [0, 'On-time rate cannot be negative'],
      max: [100, 'On-time rate cannot exceed 100'],
    },
    tasksCompleted: {
      type: Number,
      default: 0,
      min: [0, 'Tasks completed cannot be negative'],
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const StudentProfile = mongoose.model('StudentProfile', studentProfileSchema);
export default StudentProfile;
