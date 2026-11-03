import mongoose from 'mongoose';
import { now } from '../utils/time.js';

const activityDaySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    date: {
      type: String,
      required: [true, 'Date is required'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format'],
    },
    actions: {
      type: [String],
      default: [],
    },
    count: {
      type: Number,
      default: 0,
      min: 0,
    },
    freezeUsed: {
      type: Boolean,
      default: false,
    },
    createdAt: {
      type: Date,
      default: () => now(),
    },
  },
  {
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

// Unique index: exactly one record per user per IST day
activityDaySchema.index({ userId: 1, date: 1 }, { unique: true });

export const ActivityDay = mongoose.model('ActivityDay', activityDaySchema);
export default ActivityDay;
