import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { locationSubSchema } from './LocationSchema.js';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['borrower', 'lender', 'admin'], default: 'borrower' },
    avatar: { type: String, default: '' },
    phone: { type: String, default: '', trim: true, maxlength: 30 },
    gender: { type: String, default: '', trim: true, maxlength: 40 },
    rating: { type: Number, default: 0 },
    reviewsCount: { type: Number, default: 0 },
    trustTier: { type: String, default: 'Community Member' },
    bio: { type: String, default: 'BorrowHub community member.' },
    location: { type: String, default: '' },
    preferredLocation: { type: locationSubSchema, default: undefined },
    responseTime: { type: String, default: '< 30 mins' },
    isEmailVerified: { type: Boolean, default: false },
    emailVerificationToken: { type: String, select: false },
    emailVerificationExpire: { type: Date, select: false },
    emailVerificationSentAt: { type: Date, select: false },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpire: { type: Date, select: false },
    resetPasswordSentAt: { type: Date, select: false },
    tokenVersion: { type: Number, default: 0, select: false },
    adminGuardVersion: { type: Number, default: 0, select: false },
    isSuspended: { type: Boolean, default: false },
    suspendedAt: { type: Date, default: null },
    suspendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    suspensionReason: { type: String, default: '', trim: true, maxlength: 500 }
  },
  { timestamps: true }
);

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ 'preferredLocation.coordinates': '2dsphere' }, { sparse: true });

export default mongoose.model('User', userSchema);
