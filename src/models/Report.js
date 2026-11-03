import mongoose from 'mongoose';

const reportSchema = new mongoose.Schema(
  {
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'reporterId is required'],
      index: true,
    },
    targetType: {
      type: String,
      enum: {
        values: ['project', 'user', 'feedback', 'organisation'],
        message: 'Invalid targetType: {VALUE}',
      },
      required: [true, 'targetType is required'],
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'targetId is required'],
      index: true,
    },
    reason: {
      type: String,
      enum: {
        values: ['spam', 'unsafe', 'misleading', 'harassment', 'other'],
        message: 'Invalid reason: {VALUE}',
      },
      required: [true, 'reason is required'],
    },
    details: {
      type: String,
      trim: true,
      maxlength: [500, 'Details cannot exceed 500 characters'],
      default: '',
    },
    status: {
      type: String,
      enum: {
        values: ['open', 'actioned', 'dismissed'],
        message: 'Invalid status: {VALUE}',
      },
      default: 'open',
      index: true,
    },
    actionBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actionNote: {
      type: String,
      trim: true,
      default: null,
    },
    actionAt: {
      type: Date,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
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

// Unique partial index on (reporterId, targetType, targetId) for open reports
reportSchema.index(
  { reporterId: 1, targetType: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { status: 'open' } }
);

// Compound index for querying by status and creation date
reportSchema.index({ status: 1, createdAt: -1 });

export const Report = mongoose.model('Report', reportSchema);
export default Report;
