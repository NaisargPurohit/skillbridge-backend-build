import mongoose from 'mongoose';

const boostUsageSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    weekKey: {
      type: String,
      required: [true, 'Week key is required'],
      trim: true,
    },
    applicationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      required: [true, 'Application ID is required'],
      index: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
    toJSON: {
      transform(doc, ret) {
        ret.id = ret._id.toString();
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Unique compound index on (userId, weekKey)
boostUsageSchema.index({ userId: 1, weekKey: 1 }, { unique: true });

export const BoostUsage = mongoose.model('BoostUsage', boostUsageSchema);
export default BoostUsage;
