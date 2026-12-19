import mongoose from 'mongoose';

const blockedRangeSchema = new mongoose.Schema(
  {
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    reason: { type: String, trim: true, maxlength: 200, default: '' }
  },
  { _id: false }
);

const agentConfigurationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    // null represents the lender-wide default configuration; ObjectId overrides per equipment
    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Equipment',
      default: null
    },
    enabled: {
      type: Boolean,
      default: false
    },
    // Safety default: manual mode requires human approval; never default to autonomous
    mode: {
      type: String,
      enum: ['manual', 'assisted', 'autonomous'],
      default: 'manual'
    },
    listedPrice: {
      type: Number,
      min: 0,
      default: null
    },
    // Private lender pricing controls (excluded from default Mongoose projections)
    minimumPrice: {
      type: Number,
      min: 0,
      default: null,
      select: false
    },
    maxDiscountPercent: {
      type: Number,
      min: 0,
      max: 80,
      default: 0,
      select: false
    },
    negotiationEnabled: {
      type: Boolean,
      default: false
    },
    autoResponseEnabled: {
      type: Boolean,
      default: false
    },
    autoAcceptWithinPolicy: {
      type: Boolean,
      default: false
    },
    minRentalDays: {
      type: Number,
      min: 1,
      max: 365,
      default: 1
    },
    maxRentalDays: {
      type: Number,
      min: 1,
      max: 365,
      default: 30
    },
    blockedDateRanges: {
      type: [blockedRangeSchema],
      default: []
    },
    pickupPreference: {
      type: String,
      enum: ['locker', 'self_pickup', 'delivery', 'both'],
      default: 'locker'
    },
    deliveryAvailable: {
      type: Boolean,
      default: false
    },
    deliveryFee: {
      type: Number,
      min: 0,
      default: 0
    },
    securityDeposit: {
      type: Number,
      min: 0,
      default: null
    },
    cancellationPolicy: {
      type: String,
      trim: true,
      maxlength: 500,
      default: 'Standard cancellation prior to pickup.'
    },
    specialConditions: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: ''
    },
    maxNegotiationRounds: {
      type: Number,
      min: 1,
      max: 10,
      default: 4
    },
    responsePreferences: {
      tone: {
        type: String,
        enum: ['professional', 'friendly', 'concise'],
        default: 'professional'
      },
      includeDeliveryInfo: {
        type: Boolean,
        default: true
      }
    },
    internalNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
      select: false
    }
  },
  { timestamps: true }
);

agentConfigurationSchema.index({ user: 1, equipment: 1 }, { unique: true });

export default mongoose.model('AgentConfiguration', agentConfigurationSchema);
