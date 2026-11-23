import mongoose from 'mongoose';

const migrationSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    appliedAt: {
      type: Date,
      default: Date.now,
    },
    batch: {
      type: Number,
      required: true,
      default: 1,
    },
  },
  {
    timestamps: true,
  }
);

export const Migration = mongoose.models.Migration || mongoose.model('Migration', migrationSchema);
export default Migration;
