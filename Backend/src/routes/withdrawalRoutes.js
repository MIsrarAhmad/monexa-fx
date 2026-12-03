// src/routes/withdrawalRoutes.js
import express from 'express';
import { requestWithdrawal } from '../controllers/withdrawalController.js';
import { protect, requireVerifiedEmail } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/request', protect, requireVerifiedEmail, requestWithdrawal);

export default router;