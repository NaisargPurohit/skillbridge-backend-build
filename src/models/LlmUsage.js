import mongoose from 'mongoose';

const LLM_RETENTION_SECONDS = 180 * 24 * 60 * 60; // 180 days default

const llmUsageSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    task: {
      type: String,
      required: [true, 'Task is required'],
      trim: true,
      index: true,
    },
    provider: {
      type: String,
      required: [true, 'Provider is required'],
      trim: true,
    },
    model: {
      type: String,
      required: [true, 'Model is required'],
      trim: true,
    },
    promptTokens: {
      type: Number,
      default: 0,
    },
    completionTokens: {
      type: Number,
      default: 0,
    },
    latencyMs: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['success', 'failure', 'cached', 'refused'],
      default: 'success',
      index: true,
    },
    cached: {
      type: Boolean,
      default: false,
    },
    promptVersion: {
      type: String,
      default: '1.0.0',
    },
    promptHash: {
      type: String,
      default: null,
    },
    promptLength: {
      type: Number,
      default: 0,
    },
    estimatedCostINR: {
      type: Number,
      default: 0,
    },
    errorMessage: {
      type: String,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      expires: LLM_RETENTION_SECONDS,
      index: true,
    },
  },
  {
    timestamps: false,
  }
);

// Compound index for date-range usage analytics
llmUsageSchema.index({ createdAt: -1, task: 1 });
llmUsageSchema.index({ userId: 1, createdAt: -1 });

export const LlmUsage = mongoose.model('LlmUsage', llmUsageSchema);

export default LlmUsage;
