import mongoose from 'mongoose';

const jobRunSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Job name is required'],
      trim: true,
      index: true,
    },
    key: {
      type: String,
      required: [true, 'Job key is required'],
      trim: true,
    },
    ranAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    result: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    error: {
      type: String,
      default: null,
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

// Enforce unique execution per job name and deduplication key (e.g. IST date or hour)
jobRunSchema.index({ name: 1, key: 1 }, { unique: true });

export const JobRun = mongoose.model('JobRun', jobRunSchema);
export default JobRun;

