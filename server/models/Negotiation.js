import mongoose from 'mongoose';

export const NEGOTIATION_STATUSES = [
  'REQUEST_CREATED',
  'NEGOTIATING',
  'OFFER_RECEIVED',
  'AWAITING_BORROWER_APPROVAL',
  'AWAITING_LENDER_APPROVAL',
  'READY_FOR_BOOKING',
  'BACKEND_AVAILABILITY_RECHECK',
  'BOOKING_CREATED',
  'REJECTED',
  'EXPIRED',
  'CANCELLED',
  'FAILED'
];

export const TERMINAL_NEGOTIATION_STATUSES = [
  'BOOKING_CREATED',
  'REJECTED',
  'EXPIRED',
  'CANCELLED',
  'FAILED'
];

const pendingDraftSchema = new mongoose.Schema(
  {
    action: { type: String, trim: true, default: '' },
    decision: { type: String, trim: true, default: '' },
    dailyPrice: { type: Number, min: 0, default: null },
    deliveryFee: { type: Number, min: 0, default: 0 },
    securityDeposit: { type: Number, min: 0, default: 0 },
    messageText: { type: String, trim: true, maxlength: 1000, default: '' },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const negotiationSchema = new mongoose.Schema(
  {
    borrower: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    lender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Equipment',
      required: true,
      index: true
    },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    rentalDays: { type: Number, required: true, min: 1 },
    pickupMethod: {
      type: String,
      enum: ['locker', 'self_pickup', 'delivery'],
      default: 'locker'
    },
    borrowerBudgetPerDay: { type: Number, min: 0, default: null },
    requirementsSummary: { type: String, trim: true, maxlength: 1000, default: '' },
    status: {
      type: String,
      enum: NEGOTIATION_STATUSES,
      default: 'REQUEST_CREATED',
      index: true
    },
    currentOffer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'NegotiationOffer',
      default: null
    },
    pendingLenderDraft: {
      type: pendingDraftSchema,
      default: null
    },
    roundCount: { type: Number, default: 0, min: 0 },
    maxRounds: { type: Number, default: 4, min: 1, max: 10 },
    borrowerApproved: { type: Boolean, default: false },
    borrowerApprovedAt: { type: Date, default: null },
    lenderApproved: { type: Boolean, default: false },
    lenderApprovedAt: { type: Date, default: null },
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      default: null
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128
    },
    expiresAt: { type: Date, required: true },
    lastActivityAt: { type: Date, default: Date.now },
    stoppedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    stopReason: { type: String, trim: true, maxlength: 500, default: '' },
    failureReason: { type: String, trim: true, maxlength: 500, default: '' }
  },
  { timestamps: true }
);

negotiationSchema.index({ borrower: 1, status: 1, updatedAt: -1 });
negotiationSchema.index({ lender: 1, status: 1, updatedAt: -1 });
negotiationSchema.index({ equipment: 1, borrower: 1, status: 1 });
negotiationSchema.index(
  { borrower: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
negotiationSchema.index(
  { booking: 1 },
  { unique: true, partialFilterExpression: { booking: { $type: 'objectId' } } }
);

export default mongoose.model('Negotiation', negotiationSchema);
