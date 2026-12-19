import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: [
        'booking_request',
        'booking_update',
        'message',
        'negotiation',
        'review',
        'email_verified',
        'moderation',
        'report'
      ],
      required: true
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    link: { type: String, default: '', maxlength: 300 },
    eventId: { type: String, trim: true, maxlength: 200 },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
    relatedEntityType: {
      type: String,
      enum: ['booking', 'equipment', 'user', 'review', 'report', 'message', 'negotiation', 'offer']
    },
    relatedEntityId: { type: mongoose.Schema.Types.ObjectId },
    readAt: { type: Date, default: null }
  },
  { timestamps: true }
);

notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, readAt: 1 });
notificationSchema.index(
  { eventId: 1 },
  { unique: true, partialFilterExpression: { eventId: { $type: 'string' } } }
);

export default mongoose.model('Notification', notificationSchema);
