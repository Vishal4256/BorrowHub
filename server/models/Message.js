import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    clientMessageId: { type: String, trim: true, maxlength: 128 },
    readAt: { type: Date, default: null },
    isSystem: { type: Boolean, default: false }
  },
  { timestamps: true }
);

// Compound Indexes for fast chat thread retrieval & security filtering
messageSchema.index({ sender: 1, recipient: 1, createdAt: 1 });
messageSchema.index({ recipient: 1, sender: 1, createdAt: 1 });
messageSchema.index({ booking: 1 });
messageSchema.index({ createdAt: -1 });
messageSchema.index(
  { sender: 1, clientMessageId: 1 },
  { unique: true, partialFilterExpression: { clientMessageId: { $type: 'string' } } }
);
messageSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });

export default mongoose.model('Message', messageSchema);
