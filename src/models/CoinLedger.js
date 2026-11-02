import mongoose from 'mongoose';
import { now } from '../utils/time.js';

const coinLedgerSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    delta: {
      type: Number,
      required: [true, 'Delta is required'],
      validate: {
        validator: Number.isInteger,
        message: 'Delta must be an integer',
      },
    },
    type: {
      type: String,
      required: [true, 'Type is required'],
      enum: {
        values: ['earn', 'spend', 'hold', 'release', 'forfeit'],
        message: 'Invalid ledger entry type: {VALUE}',
      },
    },
    reason: {
      type: String,
      required: [true, 'Reason is required'],
      trim: true,
    },
    refId: {
      type: String,
      required: [true, 'RefId is required'],
      trim: true,
    },
    balanceAfter: {
      type: Number,
      required: [true, 'Balance after is required'],
      min: [0, 'Balance after cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Balance after must be an integer',
      },
    },
    meta: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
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
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Unique index on (userId, reason, refId) for strict idempotency
coinLedgerSchema.index({ userId: 1, reason: 1, refId: 1 }, { unique: true });

// Index on (userId, createdAt desc) for fast timeline queries
coinLedgerSchema.index({ userId: 1, createdAt: -1 });

export const CoinLedger = mongoose.model('CoinLedger', coinLedgerSchema);
export default CoinLedger;
