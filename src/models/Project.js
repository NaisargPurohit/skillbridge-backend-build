import mongoose from 'mongoose';

const skillItemSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    level: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    weight: {
      type: Number,
      min: 1,
      max: 3,
      default: 1,
    },
  },
  { _id: false }
);

const scopeCardSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      trim: true,
      maxlength: [100, 'Title cannot exceed 100 characters'],
      default: '',
    },
    summary: {
      type: String,
      trim: true,
      maxlength: [400, 'Summary cannot exceed 400 characters'],
      default: '',
    },
    deliverable: {
      type: String,
      trim: true,
      maxlength: [300, 'Deliverable cannot exceed 300 characters'],
      default: '',
    },
    acceptanceCriteria: {
      type: [String],
      default: [],
    },
    skills: {
      type: [skillItemSchema],
      default: [],
    },
    effortHours: {
      type: Number,
      min: 1,
      max: 40,
      default: null,
    },
    dueDate: {
      type: Date,
      default: null,
    },
    compensation: {
      type: String,
      enum: {
        values: ['paid', 'volunteer'],
        message: 'Invalid compensation: {VALUE}',
      },
      default: 'volunteer',
    },
    amountInr: {
      type: Number,
      default: null,
    },
    revisionLimit: {
      type: Number,
      min: 0,
      max: 3,
      default: 2,
    },
    sdgTags: {
      type: [{ type: Number, min: 1, max: 17 }],
      default: [],
    },
    isGreen: {
      type: Boolean,
      default: false,
    },
    supervisorNote: {
      type: String,
      trim: true,
      maxlength: [200, 'Supervisor note cannot exceed 200 characters'],
      default: '',
    },
    teamSize: {
      type: Number,
      min: 1,
      max: 3,
      default: 1,
    },
  },
  { _id: false }
);

const projectSchema = new mongoose.Schema(
  {
    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organisation',
      required: [true, 'Organisation ID is required'],
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Created by user ID is required'],
      index: true,
    },
    status: {
      type: String,
      enum: {
        values: ['Draft', 'Published', 'Assigned', 'Submitted', 'Revision', 'Accepted', 'Closed'],
        message: 'Invalid project status: {VALUE}',
      },
      default: 'Draft',
      index: true,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    assignedAt: {
      type: Date,
      default: null,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    closedAt: {
      type: Date,
      default: null,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    visibleToAllAt: {
      type: Date,
      default: null,
    },
    isUrgent: {
      type: Boolean,
      default: false,
    },
    teamSize: {
      type: Number,
      default: 1,
      min: 1,
      max: 3,
    },
    team: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default: [],
    },
    removed: {
      type: Boolean,
      default: false,
      index: true,
    },
    ghostFlagged: {
      type: Boolean,
      default: false,
      index: true,
    },
    deadlineReminderSent: {
      type: Boolean,
      default: false,
      index: true,
    },
    scopeCard: {
      type: scopeCardSchema,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        ret.id = ret._id.toString();
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Indexes for filtering, sorting and text search
projectSchema.index(
  {
    'scopeCard.title': 'text',
    'scopeCard.summary': 'text',
    'scopeCard.skills.name': 'text',
  },
  {
    weights: {
      'scopeCard.title': 3,
      'scopeCard.skills.name': 2,
      'scopeCard.summary': 1,
    },
    name: 'project_text_search_index',
  }
);
projectSchema.index({
  status: 1,
  'scopeCard.compensation': 1,
  'scopeCard.dueDate': 1,
});
projectSchema.index({ 'scopeCard.dueDate': 1 });
projectSchema.index({ status: 1, publishedAt: -1 });
projectSchema.index({ assignedTo: 1, status: 1, 'scopeCard.dueDate': 1 });
projectSchema.index({ createdBy: 1, status: 1 });

export const Project = mongoose.model('Project', projectSchema);
export default Project;
