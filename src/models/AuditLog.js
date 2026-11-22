import mongoose from 'mongoose';
import { AppError } from '../utils/errors.js';
import { RETENTION } from '../config/retention.js';

const auditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'actorId is required'],
      index: true,
    },
    action: {
      type: String,
      required: [true, 'action is required'],
      trim: true,
      index: true,
    },
    targetType: {
      type: String,
      required: [true, 'targetType is required'],
      trim: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'targetId is required'],
      index: true,
    },
    reason: {
      type: String,
      trim: true,
      default: null,
    },
    meta: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  {
    timestamps: false,
    versionKey: false,
    toJSON: {
      transform(doc, ret) {
        ret.id = ret._id.toString();
        return ret;
      },
    },
  }
);

// Enforce append-only: throw error on any mutation or individual deletion
const preventMutation = function (next) {
  const err = new AppError(
    400,
    'AUDIT_LOG_IMMUTABLE',
    'AuditLog entries are append-only and cannot be modified or deleted'
  );
  if (typeof next === 'function') {
    return next(err);
  }
  throw err;
};

// Document save middleware: prevent updates to existing documents
auditLogSchema.pre('save', function (next) {
  if (!this.isNew) {
    return next(
      new AppError(
        400,
        'AUDIT_LOG_IMMUTABLE',
        'AuditLog entries are append-only and cannot be modified or deleted'
      )
    );
  }
  next();
});

// Query middlewares
auditLogSchema.pre('updateOne', preventMutation);
auditLogSchema.pre('updateMany', preventMutation);
auditLogSchema.pre('findOneAndUpdate', preventMutation);
auditLogSchema.pre('findOneAndReplace', preventMutation);
auditLogSchema.pre('replaceOne', preventMutation);
auditLogSchema.pre('deleteOne', preventMutation);
auditLogSchema.pre('findOneAndDelete', preventMutation);

// Allow test suite cleanup via deleteMany in test environment
auditLogSchema.pre('deleteMany', function (next) {
  if (process.env.NODE_ENV === 'test') {
    return next();
  }
  return preventMutation(next);
});

// TTL index: audit logs automatically expire after 365 days reading from retention config
auditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION.AUDIT_LOG_SECONDS });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
export default AuditLog;
