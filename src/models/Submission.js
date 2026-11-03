import mongoose from 'mongoose';

const submissionLinkSchema = new mongoose.Schema(
  {
    label: {
      type: String,
      required: [true, 'Link label is required'],
      trim: true,
      maxlength: [100, 'Link label cannot exceed 100 characters'],
    },
    url: {
      type: String,
      required: [true, 'Link URL is required'],
      trim: true,
      validate: {
        validator: (v) => {
          if (!v) return false;
          try {
            const parsed = new URL(v);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
          } catch {
            return false;
          }
        },
        message: 'Link URL must use http or https protocol',
      },
    },
  },
  { _id: false }
);

const submissionSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: [true, 'Project ID is required'],
      index: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Student ID is required'],
      index: true,
    },
    revisionNo: {
      type: Number,
      required: [true, 'Revision number is required'],
      min: [1, 'Revision number must be at least 1'],
    },
    links: {
      type: [submissionLinkSchema],
      required: [true, 'Links are required'],
      validate: [
        {
          validator: (val) => Array.isArray(val) && val.length >= 1 && val.length <= 5,
          message: 'Submissions must contain between 1 and 5 links',
        },
      ],
    },
    note: {
      type: String,
      trim: true,
      maxlength: [500, 'Note cannot exceed 500 characters'],
      default: '',
    },
    isLate: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: {
        values: ['submitted', 'accepted', 'revision_requested'],
        message: 'Invalid submission status: {VALUE}',
      },
      default: 'submitted',
      index: true,
    },
    requesterComment: {
      type: String,
      trim: true,
      maxlength: [500, 'Requester comment cannot exceed 500 characters'],
      default: '',
    },
    createdAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    decidedAt: {
      type: Date,
      default: null,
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

// Unique index enforcing sequential revision numbers per project
submissionSchema.index({ projectId: 1, revisionNo: 1 }, { unique: true });

// Compound index for querying project submissions sorted by newest first
submissionSchema.index({ projectId: 1, createdAt: -1 });

export const Submission = mongoose.model('Submission', submissionSchema);
export default Submission;

