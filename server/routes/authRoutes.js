import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { generateToken, protect } from '../middleware/auth.js';
import { authLimiter, emailSecurityLimiter } from '../middleware/rateLimiter.js';
import { sendEmail, verificationEmailTemplate, resetPasswordEmailTemplate } from '../utils/sendEmail.js';
import { isValidImageUrl } from '../utils/urlValidator.js';
import { normalizeLocationInput } from '../utils/locationValidator.js';
import { notifyEmailVerified } from '../utils/notifications.js';

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const resolveFrontendUrl = () => {
  const configured =
    process.env.FRONTEND_URL ||
    (process.env.CLIENT_URL ? process.env.CLIENT_URL.split(',')[0].trim() : '') ||
    'http://localhost:5173';
  return configured.replace(/\/+$/, '');
};

const determineEmailFailureStage = () => {
  if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) {
    return 'missing_email_configuration';
  }
  return 'brevo_api_request';
};

const createVerificationAttempt = () => {
  const verifyToken = crypto.randomBytes(20).toString('hex');
  const hashedToken = crypto.createHash('sha256').update(verifyToken).digest('hex');
  const attemptSentAt = new Date();
  const expireAt = new Date(Date.now() + 10 * 60 * 1000);
  const verifyUrl = `${resolveFrontendUrl()}/verify-email/${verifyToken}`;
  return { verifyToken, hashedToken, attemptSentAt, expireAt, verifyUrl };
};

const rollbackVerificationAttempt = async (userId, hashedAttemptToken, attemptSentAt) => {
  if (!hashedAttemptToken || !attemptSentAt) return;
  try {
    await User.updateOne(
      {
        _id: userId,
        emailVerificationToken: hashedAttemptToken,
        emailVerificationSentAt: attemptSentAt
      },
      {
        $unset: {
          emailVerificationToken: '',
          emailVerificationExpire: '',
          emailVerificationSentAt: ''
        }
      }
    );
  } catch (rollbackErr) {
    console.error('[BorrowHub Email] Failed to clear verification attempt:', {
      stage: 'failed_attempt_cleanup',
      error: typeof rollbackErr?.message === 'string' ? rollbackErr.message.slice(0, 300) : 'Unknown error'
    });
  }
};

const sanitizeUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  avatar: user.avatar,
  phone: user.phone || '',
  gender: user.gender || '',
  trustTier: user.trustTier,
  rating: user.rating,
  reviewsCount: user.reviewsCount || 0,
  location: user.location,
  preferredLocation: user.preferredLocation,
  bio: user.bio,
  createdAt: user.createdAt,
  isEmailVerified: user.isEmailVerified === true
});

// POST /api/auth/register - Rate-limited, validated user registration
router.post('/register', authLimiter, async (req, res) => {
  try {
    const { name, email, password, confirmPassword, role, location, preferredLocation, bio, avatar } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'A valid full name is required.' });
    }

    if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }

    if (!password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    if (Object.hasOwn(req.body, 'confirmPassword') && password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    if (avatar && !isValidImageUrl(avatar)) {
      return res.status(400).json({ error: 'Invalid avatar image URL or protocol.' });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(400).json({ error: 'A user with this email address already exists.' });
    }

    // Role assignment security:
    // Admin role cannot be self-assigned via public signup without secret key
    let assignedRole = 'borrower';
    if (role === 'lender') {
      assignedRole = 'lender';
    } else if (role === 'admin') {
      const adminKey = req.headers['x-admin-key'] || req.body.adminSecretKey;
      if (process.env.ADMIN_SECRET_KEY && adminKey === process.env.ADMIN_SECRET_KEY) {
        assignedRole = 'admin';
      } else {
        return res.status(403).json({
          error: 'Unauthorized: Admin role cannot be self-assigned via public registration.'
        });
      }
    }

    let normalizedPreferredLocation;
    let resolvedLocationStr = typeof location === 'string' ? location.trim() : '';

    const rawLocObj = preferredLocation ?? (location && typeof location === 'object' ? location : undefined);
    if (rawLocObj !== undefined) {
      const normalized = normalizeLocationInput(rawLocObj, { requireCoordinates: true });
      if (!normalized.valid) {
        return res.status(400).json({ error: normalized.error });
      }
      normalizedPreferredLocation = normalized.value;
      if (!resolvedLocationStr) {
        resolvedLocationStr = normalized.displayLabel || normalized.value.address;
      }
    }

    const { hashedToken, attemptSentAt, expireAt, verifyUrl } = createVerificationAttempt();

    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      role: assignedRole,
      avatar: avatar ? avatar.trim() : '',
      location: resolvedLocationStr,
      ...(normalizedPreferredLocation ? { preferredLocation: normalizedPreferredLocation } : {}),
      bio: bio ? bio.trim() : 'BorrowHub community member.',
      isEmailVerified: false,
      emailVerificationToken: hashedToken,
      emailVerificationExpire: expireAt,
      emailVerificationSentAt: attemptSentAt
    });

    let emailSent = false;
    const failureStage = determineEmailFailureStage();
    try {
      await sendEmail({
        to: user.email,
        subject: 'Verify your BorrowHub account',
        htmlContent: verificationEmailTemplate({ verifyUrl, name: user.name })
      });
      emailSent = true;
    } catch (emailErr) {
      console.error('[BorrowHub Email] Registration verification send failed:', {
        stage: failureStage,
        errorName: typeof emailErr?.name === 'string' ? emailErr.name.slice(0, 100) : 'UnknownError'
      });
      await rollbackVerificationAttempt(user._id, hashedToken, attemptSentAt);
    }

    // Critical security rule: registration never issues an ordinary authenticated JWT.
    // Users must verify their email address before logging in.
    res.status(201).json({
      success: true,
      requiresEmailVerification: true,
      emailSent,
      message: emailSent
        ? 'Your account has been created. Please verify your email address before logging in.'
        : 'Your account has been created, but we could not send the verification email right now. Please use Send Verification Email before logging in.',
      user: sanitizeUser(user)
    });
  } catch (err) {
    res.status(500).json({ error: 'Registration failed', details: err.message });
  }
});

// POST /api/auth/login - Rate-limited, verified-only authentication
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Please provide both email and password.' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+tokenVersion');
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Mandatory verification check BEFORE account session or private data
    if (user.isEmailVerified !== true) {
      return res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        error: 'Please verify your email address before logging in.',
        requiresEmailVerification: true,
        email: user.email
      });
    }

    if (user.isSuspended === true || user.trustTier === 'Suspended') {
      return res.status(403).json({
        code: 'ACCOUNT_SUSPENDED',
        error: 'This account has been suspended. Contact BorrowHub support for assistance.'
      });
    }

    const token = generateToken(user);

    res.json({
      success: true,
      user: sanitizeUser(user),
      token
    });
  } catch (err) {
    res.status(500).json({ error: 'Login failed', details: err.message });
  }
});

// GET /api/auth/me - Protected session verification
router.get('/me', protect, async (req, res) => {
  res.json({
    success: true,
    user: sanitizeUser(req.user)
  });
});

// PATCH /api/auth/profile - Update only fields users may edit on their own profile
router.patch('/profile', protect, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'A profile update object is required.' });
    }

    const editableFields = new Set(['name', 'avatar', 'phone', 'gender', 'bio', 'preferredLocation']);
    const unsupportedField = Object.keys(req.body).find((field) => !editableFields.has(field));
    if (unsupportedField) {
      return res.status(400).json({ error: `Profile field "${unsupportedField}" cannot be updated.` });
    }
    if (Object.keys(req.body).length === 0) {
      return res.status(400).json({ error: 'At least one profile field must be provided.' });
    }

    const user = await User.findById(req.user._id).select('-password');
    if (!user) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    const { name, avatar, phone, gender, bio, preferredLocation } = req.body;

    if (Object.hasOwn(req.body, 'name')) {
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
        return res.status(400).json({ error: 'Name must be between 1 and 100 characters.' });
      }
      user.name = name.trim();
    }

    if (Object.hasOwn(req.body, 'avatar')) {
      if (typeof avatar !== 'string' || (avatar.trim() && !isValidImageUrl(avatar))) {
        return res.status(400).json({ error: 'Invalid avatar image URL or protocol.' });
      }
      user.avatar = avatar.trim();
    }

    for (const [field, value, maxLength] of [
      ['phone', phone, 30],
      ['gender', gender, 40],
      ['bio', bio, 500]
    ]) {
      if (!Object.hasOwn(req.body, field)) continue;
      if (typeof value !== 'string' || value.trim().length > maxLength) {
        return res.status(400).json({ error: `${field} must be a string of at most ${maxLength} characters.` });
      }
      user[field] = value.trim();
    }

    if (Object.hasOwn(req.body, 'preferredLocation')) {
      if (preferredLocation === null) {
        user.preferredLocation = undefined;
        user.location = '';
      } else {
        const normalized = normalizeLocationInput(preferredLocation, { requireCoordinates: true });
        if (!normalized.valid) {
          return res.status(400).json({ error: normalized.error });
        }
        user.preferredLocation = normalized.value;
        user.location = normalized.displayLabel || normalized.value.address;
      }
    }

    await user.save();
    res.json({ success: true, user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update profile', details: err.message });
  }
});

// PATCH /api/auth/change-password - Change password and invalidate all existing sessions
router.patch('/change-password', protect, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmNewPassword } = req.body || {};
    if (
      typeof currentPassword !== 'string' ||
      typeof newPassword !== 'string' ||
      typeof confirmNewPassword !== 'string'
    ) {
      return res.status(400).json({ error: 'Current password, new password, and confirmation are required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if (newPassword !== confirmNewPassword) {
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'New password must be different from the current password.' });
    }

    const user = await User.findById(req.user._id).select(
      '+password +tokenVersion +resetPasswordToken +resetPasswordExpire +resetPasswordSentAt'
    );
    if (!user) {
      return res.status(404).json({ error: 'User account not found.' });
    }
    if (!(await user.matchPassword(currentPassword))) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    user.password = newPassword;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    user.resetPasswordSentAt = undefined;
    await user.save();

    res.json({
      success: true,
      message: 'Password changed successfully. Please log in again.'
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to change password', details: err.message });
  }
});

// PUT / PATCH /api/auth/location - Update authenticated user's preferred location
const handleUpdateUserLocation = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    if (!user) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    if (req.body?.clear === true || req.body?.preferredLocation === null) {
      user.preferredLocation = undefined;
      user.location = '';
      await user.save();
      return res.json({
        success: true,
        user: sanitizeUser(user)
      });
    }

    const rawLoc = req.body?.preferredLocation ?? req.body?.location ?? req.body;
    const normalized = normalizeLocationInput(rawLoc, { requireCoordinates: true });
    if (!normalized.valid) {
      return res.status(400).json({ error: normalized.error });
    }

    user.preferredLocation = normalized.value;
    user.location = normalized.displayLabel || normalized.value.address;
    await user.save();

    res.json({
      success: true,
      user: sanitizeUser(user)
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update preferred location', details: err.message });
  }
};

router.put('/location', protect, handleUpdateUserLocation);
router.patch('/location', protect, handleUpdateUserLocation);

// POST /api/auth/resend-verification - Send a fresh verification link for an unverified account
router.post('/resend-verification', emailSecurityLimiter, async (req, res) => {
  let failureStage = 'mongodb_user_lookup';
  let savedAttempt = false;
  let hashedAttemptToken = null;
  let attemptSentAt = null;
  let targetUserId = null;

  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }

    const user = await User.findOne({ email }).select('+emailVerificationSentAt');
    if (!user || user.isEmailVerified === true) {
      return res.json({
        success: true,
        message: 'If an unverified account exists for this email address, a verification email has been sent.'
      });
    }

    targetUserId = user._id;

    if (user.emailVerificationSentAt && Date.now() - new Date(user.emailVerificationSentAt).getTime() < 60 * 1000) {
      const retryAfter = Math.ceil((60 * 1000 - (Date.now() - new Date(user.emailVerificationSentAt).getTime())) / 1000);
      return res.status(429).json({ error: 'Please wait before requesting another verification email.', retryAfter });
    }

    failureStage = 'token_generation';
    const attempt = createVerificationAttempt();
    hashedAttemptToken = attempt.hashedToken;
    attemptSentAt = attempt.attemptSentAt;

    user.emailVerificationToken = attempt.hashedToken;
    user.emailVerificationExpire = attempt.expireAt;
    user.emailVerificationSentAt = attempt.attemptSentAt;
    failureStage = 'mongodb_document_save';
    await user.save();
    savedAttempt = true;

    failureStage = determineEmailFailureStage();
    await sendEmail({
      to: user.email,
      subject: 'Verify your BorrowHub account',
      htmlContent: verificationEmailTemplate({ verifyUrl: attempt.verifyUrl, name: user.name })
    });

    res.json({
      success: true,
      message: 'Verification email sent successfully. Please check your inbox or spam folder. The verification link is valid for 10 minutes.'
    });
  } catch (err) {
    console.error('[BorrowHub Email] Resend verification failed:', {
      stage: failureStage,
      errorName: typeof err?.name === 'string' ? err.name.slice(0, 100) : 'UnknownError'
    });

    if (savedAttempt && targetUserId) {
      await rollbackVerificationAttempt(targetUserId, hashedAttemptToken, attemptSentAt);
    }
    res.status(500).json({ error: 'Failed to send verification email.' });
  }
});

// POST /api/auth/verify-email - Explicitly reject missing tokens
router.post('/verify-email', (req, res) => {
  res.status(400).json({ error: 'Verification token is missing.' });
});

// POST /api/auth/verify-email/:token - Confirmed by the user to prevent link scanners from consuming it
router.post('/verify-email/:token', async (req, res) => {
  try {
    const { token } = req.params;
    if (!token || !/^[a-f0-9]+$/i.test(token)) {
      return res.status(400).json({ error: 'Invalid verification token.' });
    }
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOneAndUpdate(
      {
        emailVerificationToken: hashedToken,
        emailVerificationExpire: { $gt: new Date() },
        isEmailVerified: { $ne: true }
      },
      {
        $set: { isEmailVerified: true },
        $unset: {
          emailVerificationToken: '',
          emailVerificationExpire: '',
          emailVerificationSentAt: ''
        }
      },
      { new: true }
    );
    if (!user) {
      return res.status(400).json({ error: 'The verification link is invalid, expired, or has already been used.' });
    }
    await notifyEmailVerified(user._id);
    res.json({
      success: true,
      message: 'Your email has been verified successfully. You can now log in to BorrowHub.',
      user: sanitizeUser(user)
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to verify email.' });
  }
});

// POST /api/auth/forgot-password - Always return the same generic response
router.post('/forgot-password', emailSecurityLimiter, async (req, res) => {
  const genericMessage = 'If an account exists with this email address, a password reset link will be sent.';
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(email)) {
      return res.json({ success: true, message: genericMessage });
    }

    const user = await User.findOne({ email }).select('+resetPasswordSentAt');
    if (user) {
      if (!user.resetPasswordSentAt || Date.now() - new Date(user.resetPasswordSentAt).getTime() >= 60 * 1000) {
        const resetToken = crypto.randomBytes(20).toString('hex');
        const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');
        user.resetPasswordToken = hashedToken;
        user.resetPasswordExpire = new Date(Date.now() + 2 * 60 * 1000);
        user.resetPasswordSentAt = new Date();
        await user.save();

        const resetUrl = `${resolveFrontendUrl()}/reset-password/${resetToken}`;
        await sendEmail({
          to: user.email,
          subject: 'Reset your BorrowHub password',
          htmlContent: resetPasswordEmailTemplate({ resetUrl, name: user.name })
        });
      }
    }
  } catch (err) {
    // Do not reveal account or delivery status.
  }
  res.json({ success: true, message: genericMessage });
});

// POST /api/auth/reset-password/:token - Single-use atomic reset and session invalidation
router.post('/reset-password/:token', emailSecurityLimiter, async (req, res) => {
  try {
    const password = req.body?.password;
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.findOneAndUpdate(
      {
        resetPasswordToken: hashedToken,
        resetPasswordExpire: { $gt: new Date() }
      },
      {
        $set: { password: hashedPassword },
        $unset: { resetPasswordToken: '', resetPasswordExpire: '', resetPasswordSentAt: '' },
        $inc: { tokenVersion: 1 }
      },
      { new: true }
    );
    if (!user) {
      return res.status(400).json({ error: 'The reset link is invalid, expired, or has already been used.' });
    }
    res.json({ success: true, message: 'Password reset successfully. You can now log in with your new password.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

// GET /api/auth/users - Registered peers directory for authenticated messaging
// Privacy: Never expose password hashes or precise user coordinates to peers
router.get('/users', protect, async (req, res) => {
  try {
    const users = await User.find({
      _id: { $ne: req.user._id },
      isSuspended: { $ne: true }
    })
      .select('-password -preferredLocation')
      .sort({ createdAt: -1 });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve users', details: err.message });
  }
});

export default router;
