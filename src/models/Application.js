import mongoose from 'mongoose';

const teamConfirmationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: {
        values: ['pending', 'confirmed', 'expired'],
        message: 'Invalid confirmation status: {VALUE}',
      },
      default: 'pending',
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { _id: false }
);

const applicationSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: [true, 'Project ID is required'],
      index: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Student ID is required'],
      index: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: [500, 'Note cannot exceed 500 characters'],
      default: '',
    },
    status: {
      type: String,
      enum: {
        values: ['applied', 'withdrawn', 'selected', 'rejected'],
        message: 'Invalid application status: {VALUE}',
      },
      default: 'applied',
    },
    boosted: {
      type: Boolean,
      default: false,
    },
    stakeCoins: {
      type: Number,
      default: 0,
      min: [0, 'Stake coins cannot be negative'],
    },
    teamMembers: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default: [],
    },
    teamConfirmations: {
      type: [teamConfirmationSchema],
      default: [],
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
    toJSON: {
      transform(doc, ret) {
        ret.id = ret._id.toString();
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Unique compound index on (projectId, studentId)
applicationSchema.index({ projectId: 1, studentId: 1 }, { unique: true });

// Compound index on (projectId, status)
applicationSchema.index({ projectId: 1, status: 1 });

// Index for sorted application listings: boosted first, then oldest first
applicationSchema.index({ projectId: 1, boosted: -1, createdAt: 1 });
applicationSchema.index({ studentId: 1, createdAt: -1 });

export const Application = mongoose.model('Application', applicationSchema);
export default Application;
