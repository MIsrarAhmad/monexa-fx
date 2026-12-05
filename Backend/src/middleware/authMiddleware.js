import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';
import User from '../models/User.js';
import RevokedToken from '../models/RevokedToken.js';

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

// Protect routes - Verify JWT Token
export const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      token = req.headers.authorization.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (await RevokedToken.exists({ hash: hashToken(token) })) {
        return res.status(401).json({ success: false, error: 'Session ended. Please sign in again.' });
      }

      req.user = await User.findById(decoded.id).select('+passwordChangedAt');
      if (!req.user) {
        return res.status(401).json({ success: false, error: 'User not found' });
      }
      if (req.user.role === 'admin' && req.user.emailVerified === false) {
        return res.status(403).json({ success: false, error: 'Please verify your email address before signing in.', code: 'EMAIL_NOT_VERIFIED' });
      }
      if (req.user.passwordChangedAt && decoded.iat * 1000 < req.user.passwordChangedAt.getTime()) {
        return res.status(401).json({ success: false, error: 'Password changed. Please sign in again.' });
      }

      req.authToken = token;
      req.authTokenExpiresAt = decoded.exp;
      next();
    } catch (error) {
      if (!(error instanceof jwt.JsonWebTokenError)) {
        console.error('Authentication check failed:', error.message);
        return res.status(503).json({ success: false, error: 'Authentication is temporarily unavailable.' });
      }
      return res.status(401).json({ success: false, error: 'Not authorized, token failed' });
    }
  }

  if (!token) {
    return res.status(401).json({ success: false, error: 'Not authorized, no token' });
  }
};

export const requireVerifiedEmail = (req, res, next) => {
  if (req.user.emailVerified === false) {
    return res.status(403).json({
      success: false,
      code: 'EMAIL_NOT_VERIFIED',
      error: 'Please verify your email address before depositing or withdrawing.',
    });
  }
  next();
};

// Admin Guard - Ensure user has 'admin' role
export const adminOnly = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    res.status(403).json({ success: false, error: 'Access restricted to admin privileges only' });
  }
};