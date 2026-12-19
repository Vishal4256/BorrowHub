import mongoose from 'mongoose';

const negotiationOfferSchema = new mongoose.Schema(
  {
    negotiation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Negotiation',
      required: true,
      index: true
    },
    roundNumber: { type: Number, required: true, min: 1 },
    proposedByRole: {
      type: String,
      enum: ['borrower', 'lender', 'borrower_agent', 'lender_agent'],
      required: true
    },
    proposedByUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    dispatchMode: {
      type: String,
      enum: ['human', 'manual_approved', 'assisted', 'autonomous'],
      default: 'human'
    },
    dailyPrice: { type: Number, required: true, min: 0 },
    rentalDays: { type: Number, required: true, min: 1 },
    rentalTotal: { type: Number, required: true, min: 0 },
    securityDeposit: { type: Number, default: 0, min: 0 },
    deliveryFee: { type: Number, default: 0, min: 0 },
    pickupMethod: {
      type: String,
      enum: ['locker', 'self_pickup', 'delivery'],
      default: 'locker'
    },
    conditions: { type: String, trim: true, maxlength: 1000, default: '' },
    rationale: { type: String, trim: true, maxlength: 1000, default: '' },
    approvalStatus: {
      type: String,
      enum: ['pending', 'accepted', 'countered', 'rejected', 'expired', 'superseded'],
      default: 'pending'
    },
    idempotencyKey: { type: String, trim: true, maxlength: 128 },
    expiresAt: { type: Date, required: true }
  },
  { timestamps: true }
);

negotiationOfferSchema.index({ negotiation: 1, roundNumber: 1 });
negotiationOfferSchema.index(
  { negotiation: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export default mongoose.model('NegotiationOffer', negotiationOfferSchema);
