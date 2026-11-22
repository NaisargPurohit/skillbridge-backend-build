import mongoose from 'mongoose';
import { isValidFeedbackTag } from '../config/feedbackTags.js';

const feedbackSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: [true, 'Project ID is required'],
      index: true,
    },
    fromUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'From user ID is required'],
      index: true,
    },
    toUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'To user ID is required'],
      index: true,
    },
    fromRole: {
      type: String,
      enum: {
        values: ['student', 'requester'],
        message: 'Invalid fromRole: {VALUE}',
      },
      required: [true, 'fromRole is required'],
    },
    ratings: {
      type: mongoose.Schema.Types.Mixed,
      required: [true, 'Ratings object is required'],
    },
    overall: {
      type: Number,
      required: [true, 'Overall rating is required'],
      min: [1, 'Overall rating must be at least 1'],
      max: [5, 'Overall rating cannot exceed 5'],
    },
    tags: {
      type: [String],
      default: [],
      validate: [
        {
          validator: (arr) => arr.length <= 5,
          message: 'Cannot have more than 5 tags',
        },
        {
          validator: (arr) => arr.every(isValidFeedbackTag),
          message: 'One or more feedback tags are invalid',
        },
      ],
    },
    comment: {
      type: String,
      maxlength: [500, 'Comment cannot exceed 500 characters'],
      default: '',
      trim: true,
    },
    revealAt: {
      type: Date,
      required: [true, 'revealAt is required'],
    },
    revealedAt: {
      type: Date,
      default: null,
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

// Unique index: only one review per user per recipient per project (supports both solo and team reviews)
feedbackSchema.index({ projectId: 1, fromUserId: 1, toUserId: 1 }, { unique: true });

// Query optimization index for scheduled due feedback revelation
feedbackSchema.index({ revealedAt: 1, revealAt: 1 });
feedbackSchema.index({ toUserId: 1, revealedAt: 1, createdAt: -1 });

export const Feedback = mongoose.model('Feedback', feedbackSchema);
export default Feedback;
