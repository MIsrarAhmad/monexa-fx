import express from 'express';
import { updateProfile, changePassword, getProfilePicture, updateProfilePicture, deleteProfilePicture } from '../controllers/userController.js';
import { protect, requireVerifiedEmail } from '../middleware/authMiddleware.js';
import { uploadProfilePicture } from '../middleware/uploadProfilePicture.js';
import { selectInvestmentPlan, upgradeInvestmentPlan } from '../controllers/investmentPlanController.js';
import { getExchangeStatus, getMarketStatus, listMarketNews } from '../controllers/marketNewsController.js';

const router = express.Router();

router.get('/market-news', protect, listMarketNews);
router.get('/market-status', protect, getMarketStatus);
router.get('/exchange-status', protect, getExchangeStatus);
router.post('/investment-plan', protect, selectInvestmentPlan);
router.post('/investment-plan/upgrade', protect, requireVerifiedEmail, upgradeInvestmentPlan);
router.put('/profile', protect, updateProfile);
router.get('/profile-picture', protect, getProfilePicture);
router.put('/profile-picture', protect, uploadProfilePicture, updateProfilePicture);
router.delete('/profile-picture', protect, deleteProfilePicture);
router.put('/change-password', protect, changePassword);

export default router;