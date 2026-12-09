import jwt from 'jsonwebtoken';
import User from '../models/User.js';

export const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('CRITICAL CONFIGURATION ERROR: JWT_SECRET environment variable is missing.');
    }
    return 'borrowhub_jwt_super_secret_key_2026';
  }
  return secret;
};

export const generateToken = (user) => {
  const userId = typeof user === 'object' ? user._id : user;
  const tokenVersion = typeof user === 'object' ? (user.tokenVersion || 0) : 0;
  return jwt.sign({ id: userId, tokenVersion }, getJwtSecret(), { expiresIn: '7d' });
};

export const protect = async (req, res, next) => {
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ error: 'Not authorized: No authentication token provided' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.id).select('-password +tokenVersion');
    if (!user) {
      return res.status(401).json({ error: 'Not authorized: User account not found for provided token' });
    }
    if (user.isSuspended === true) {
      return res.status(403).json({
        code: 'ACCOUNT_SUSPENDED',
        error: 'This account has been suspended. Contact BorrowHub support for assistance.'
      });
    }
    if ((decoded.tokenVersion || 0) !== (user.tokenVersion || 0)) {
      return res.status(401).json({ error: 'Session expired: Your password was changed. Please log in again.' });
    }
    if (user.trustTier === 'Suspended') {
      return res.status(403).json({
        code: 'ACCOUNT_SUSPENDED',
        error: 'Account suspended. Contact an administrator for assistance.'
      });
    }
    if (user.isEmailVerified !== true) {
      return res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        error: 'Please verify your email address before accessing BorrowHub.'
      });
    }
    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Session expired: Your login token has expired. Please log in again.' });
    }
    return res.status(401).json({ error: 'Not authorized: Invalid authentication token' });
  }
};

export const adminOnly = (req, res, next) => {
  if (
    req.user &&
    req.user.role === 'admin' &&
    req.user.isSuspended !== true &&
    req.user.trustTier !== 'Suspended' &&
    req.user.isEmailVerified === true
  ) {
    next();
  } else {
    res.status(403).json({ error: 'Forbidden: Administrative privileges required' });
  }
};

export const requireVerifiedEmail = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Please log in first.' });
  }
  if (req.user.isEmailVerified !== true) {
    return res.status(403).json({
      code: 'EMAIL_NOT_VERIFIED',
      error: 'Please verify your email address to continue.'
    });
  }
  next();
};
