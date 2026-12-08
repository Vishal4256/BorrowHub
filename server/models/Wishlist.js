import mongoose from 'mongoose';

const wishlistSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Equipment',
      required: true
    }
  },
  { timestamps: true }
);

wishlistSchema.index({ user: 1, equipment: 1 }, { unique: true });
wishlistSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model('Wishlist', wishlistSchema);
