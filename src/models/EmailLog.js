import mongoose from 'mongoose';
import { RETENTION } from '../config/retention.js';

const emailLogSchema = new mongoose.Schema(
  {
    to: {
      type: String,
      required: [true, 'Recipient identifier is required'],
      index: true,
    },
    template: {
      type: String,
      required: [true, 'Template name is required'],
      index: true,
    },
    status: {
      type: String,
      enum: {
        values: ['sent', 'failed', 'skipped'],
        message: 'Invalid status: {VALUE}',
      },
      required: [true, 'Status is required'],
      index: true,
    },
    attempts: {
      type: Number,
      required: true,
      default: 1,
      min: 0,
    },
    error: {
      type: String,
      default: null,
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
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// TTL index: documents automatically expire after 90 days reading from retention config
emailLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION.EMAIL_LOGS_SECONDS });

export const EmailLog = mongoose.model('EmailLog', emailLogSchema);
export default EmailLog;
