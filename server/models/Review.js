import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
    equipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', required: true },
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reviewerName: { type: String, required: true },
    reviewType: { type: String, enum: ['equipment', 'lender', 'borrower'] },
    reviewedUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, maxlength: 2000 },
    isHidden: { type: Boolean, default: false },
    moderationReason: { type: String, default: '' }
  },
  { timestamps: true }
);

reviewSchema.index(
  { booking: 1, reviewType: 1 },
  {
    unique: true,
    partialFilterExpression: { reviewType: { $exists: true } },
    name: 'unique_review_per_booking_type'
  }
);
reviewSchema.index({ equipment: 1, reviewType: 1, createdAt: -1 });
reviewSchema.index({ reviewedUser: 1, reviewType: 1, createdAt: -1 });

export default mongoose.model('Review', reviewSchema);
