// Backend/src/models/User.js
import mongoose from 'mongoose';
import { isValidCountryCode } from '../utils/countries.js';
import { isValidDateOfBirth } from '../utils/dateOfBirth.js';

export const USER_GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide a name'],
      trim: true,
    },
    fatherName: {
      type: String,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    gender: {
      type: String,
      enum: USER_GENDERS,
    },
    dateOfBirth: {
      type: String,
      validate: isValidDateOfBirth,
    },
    country: {
      type: String,
      validate: isValidCountryCode,
    },
    profilePicture: {
      type: Buffer,
      select: false,
    },
    profilePictureType: {
      type: String,
      select: false,
    },
    email: {
      type: String,
      required: [true, 'Please provide an email'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    emailVerified: {
      type: Boolean,
    },
    emailVerificationToken: {
      type: String,
      select: false,
    },
    emailVerificationExpires: {
      type: Date,
      select: false,
    },
    password: {
      type: String,
      required: [true, 'Please provide a password'],
      minlength: 8,
      select: false,
    },
    passwordResetToken: {
      type: String,
      select: false,
    },
    passwordResetExpires: {
      type: Date,
      select: false,
    },
    passwordChangedAt: {
      type: Date,
      select: false,
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },
    investmentPlan: {
      type: String,
      enum: ['MICRO', 'MACRO', 'PENDING'],
    },
    macroConvertedAt: Date,
    referralQualifiedAt: Date,
    referralCode: {
      type: String,
      unique: true,
      required: true,
    },
    adminReferralCode: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      uppercase: true,
    },
    referredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    hasUsedGracePeriod: {
      type: Boolean,
      default: false,
    },
    firstDepositAt: {
      type: Date,
      default: null,
      // Start of the current qualifying 24-hour activation/holding period.
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    adminProfitPaused: { type: Boolean, default: false },
    adminProfitResumedAt: { type: Date, default: null },
    profitControlRevision: { type: Number, default: 0 },
    lastKycReminderAt: Date,
    lastDepositReminderAt: Date,

    // === NEW KYC VERIFICATION FIELDS ===
    kycStatus: {
      type: String,
      enum: ['UNVERIFIED', 'PENDING', 'APPROVED', 'REJECTED'],
      default: 'UNVERIFIED',
    },
    kycDetails: {
      fullName: { type: String, default: '' },
      documentType: { type: String, default: 'PASSPORT' },
      documentNumber: { type: String, default: '' },
      idFrontUrl: { type: String, default: '' },
      idBackUrl: { type: String, default: '' },
      selfieUrl: { type: String, default: '' },
      rejectionReason: { type: String, default: '' },
      submittedAt: { type: Date, default: null },
      reviewedAt: { type: Date, default: null },
    },
  },
  {
    timestamps: true,
  }
);

const User = mongoose.model('User', userSchema);
export default User;