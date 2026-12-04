import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters long'],
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: {
      type: String,
      required: false,
      select: false,
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    role: {
      type: String,
      enum: {
        values: ['student', 'requester', 'moderator'],
        message: 'Invalid role: {VALUE}',
      },
      required: [true, 'Role is required'],
    },
    college: {
      type: String,
      trim: true,
      default: '',
    },
    premiumUntil: {
      type: Date,
      default: null,
    },
    hidden: {
      type: Boolean,
      default: false,
    },
    emailNotifications: {
      type: Boolean,
      default: true,
    },
    suspended: {
      type: Boolean,
      default: false,
      index: true,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    coinBalance: {
      type: Number,
      default: 0,
      min: [0, 'Coin balance cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Coin balance must be an integer',
      },
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Method to determine if user has active premium pass
userSchema.methods.isPremium = function () {
  if (!this.premiumUntil) return false;
  return new Date(this.premiumUntil).getTime() > Date.now();
};

export const User = mongoose.model('User', userSchema);
export default User;
