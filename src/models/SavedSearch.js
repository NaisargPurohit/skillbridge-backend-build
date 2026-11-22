import mongoose from 'mongoose';
import { now } from '../utils/time.js';

const savedSearchSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [50, 'Name cannot exceed 50 characters'],
    },
    filters: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    alertsEnabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    lastNotifiedAt: {
      type: Date,
      default: null,
    },
    notifiedProjectIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Project',
        },
      ],
      default: [],
    },
    createdAt: {
      type: Date,
      default: () => now(),
    },
  },
  {
    timestamps: false,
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

savedSearchSchema.index({ userId: 1, createdAt: -1 });
savedSearchSchema.index({ alertsEnabled: 1, userId: 1 });

export const SavedSearch = mongoose.model('SavedSearch', savedSearchSchema);
export default SavedSearch;
