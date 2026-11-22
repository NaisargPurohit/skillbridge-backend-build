import mongoose from 'mongoose';
import { RETENTION } from '../config/retention.js';

const messageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['user', 'assistant', 'system'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 2000,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const chatSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    messages: {
      type: [messageSchema],
      default: [],
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + RETENTION.CHAT_SESSIONS_SECONDS * 1000), // 90 days
      required: true,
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

// TTL index for automatic expiration after 90 days reading from retention config
chatSessionSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION.CHAT_SESSIONS_SECONDS });

export const ChatSession = mongoose.model('ChatSession', chatSessionSchema);
export default ChatSession;
