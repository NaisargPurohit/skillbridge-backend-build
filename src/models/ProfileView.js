import mongoose from 'mongoose';
import { RETENTION } from '../config/retention.js';

const profileViewSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    viewerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    viewerOrgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organisation',
      required: true,
    },
    viewerOrgName: {
      type: String,
      required: true,
      trim: true,
    },
    source: {
      type: String,
      enum: ['search', 'direct', 'application'],
      default: 'direct',
      required: true,
    },
    day: {
      type: String,
      required: true, // YYYY-MM-DD in IST
    },
    viewedAt: {
      type: Date,
      default: Date.now,
      expires: RETENTION.PROFILE_VIEWS_SECONDS,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

// Unique index on (studentId, viewerOrgId, day) so the same organisation counts once per IST day
profileViewSchema.index({ studentId: 1, viewerOrgId: 1, day: 1 }, { unique: true });

// Compound index for fast paginated retrieval ordered by newest first
profileViewSchema.index({ studentId: 1, viewedAt: -1 });

export const ProfileView = mongoose.model('ProfileView', profileViewSchema);
export default ProfileView;

