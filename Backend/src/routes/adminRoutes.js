// Backend/src/routes/adminRoutes.js
import express from 'express';
import { protect, adminOnly } from '../middleware/authMiddleware.js';
import { createWithdrawalIssueNotice, getWithdrawalIssueNotice, listWithdrawalIssueNotices } from '../controllers/withdrawalIssueController.js';
import { createAnnouncement, getAnnouncementDispatch, listAnnouncementDispatches } from '../controllers/announcementController.js';
import { getPlanReport } from '../controllers/planReportController.js';
import { getProfitControl, updateProfitControl } from '../controllers/profitControlController.js';
import {
  getAdminStats,
  getAdminUserOverview,
  getAdminCountryCounts,
  getPendingWithdrawals,
  processWithdrawalAction,
  getPendingDeposits,
  processDepositAction,
  getMaintenanceStatus,
  toggleMaintenanceStatus,
  permanentlyDeleteUser,
  getAdminReferralCode,
  getAdminFinancialLedgerUsers,
  getAdminUserFinancialLedger,
  getAdminReferralRankings,
  reviewLegacyWithdrawalUnlock,
  deductUserInvestment,
} from '../controllers/adminController.js';

const router = express.Router();

// Public route to check maintenance mode
router.get('/maintenance', getMaintenanceStatus);

// Protected Admin routes
router.use(protect, adminOnly);
router.get('/stats', getAdminStats);
router.get('/plan-report', getPlanReport);
router.get('/user-overview', getAdminUserOverview);
router.get('/country-counts', getAdminCountryCounts);
router.get('/referral-code', getAdminReferralCode);
router.get('/profit-control', getProfitControl);
router.put('/profit-control', updateProfitControl);
router.put('/profit-control/users/:userId', updateProfitControl);
router.get('/financial-ledger/users', getAdminFinancialLedgerUsers);
router.get('/financial-ledger/users/:userId', getAdminUserFinancialLedger);
router.get('/referral-rankings', getAdminReferralRankings);
router.post('/announcements', createAnnouncement);
router.get('/announcements', listAnnouncementDispatches);
router.get('/announcements/:id', getAnnouncementDispatch);
router.post('/withdrawal-issue-notices', createWithdrawalIssueNotice);
router.get('/withdrawal-issue-notices', listWithdrawalIssueNotices);
router.get('/withdrawal-issue-notices/:id', getWithdrawalIssueNotice);
router.delete('/users/:userId', permanentlyDeleteUser);
router.post('/users/:userId/withdrawal-unlock', reviewLegacyWithdrawalUnlock);
router.post('/users/:userId/investment-deduction', deductUserInvestment);
router.get('/withdrawals/pending', getPendingWithdrawals);
router.put('/withdrawals/:id/action', processWithdrawalAction);

// Admin Deposit Approval Routes (FIXES 404 ERROR)
router.get('/deposits/pending', getPendingDeposits);
router.put('/deposits/:id/action', processDepositAction);

router.put('/maintenance', toggleMaintenanceStatus);

export default router;