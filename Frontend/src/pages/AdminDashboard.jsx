// src/pages/AdminDashboard.jsx
import { Fragment, useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ShieldCheck,
  Users,
  Power,
  Check,
  X,
  ArrowUpRight,
  Vault,
  Wallet,
  User,
  Key,
  Save,
  CheckCircle,
  Search,
  Filter,
  UserCheck,
  XCircle,
  AlertCircle,
  Loader2,
  ExternalLink,
  DollarSign,
  Clock,
  Trash2,
  Copy,
  Megaphone,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import axiosInstance from '../api/axiosInstance';
import { useAuthStore } from '../store/useAuthStore';
import { useSystemStore } from '../store/useSystemStore';

import Navbar from '../components/layout/Navbar';
import Sidebar from '../components/layout/Sidebar';
import StatCard from '../components/common/StatCard';
import Toast from '../components/common/Toast';
import UserFinancialReport from '../components/dashboard/UserFinancialReport';
import { ProfitControlPanel, ProfitUserButton } from '../components/dashboard/ProfitControl';
import { PASSWORD_MIN_LENGTH, PASSWORD_PATTERN, PASSWORD_REQUIREMENTS } from '../utils/passwordPolicy';

const formatUsdt = (amount) => `$${Number(amount || 0).toFixed(2)} USDT`;
const formatDate = (date) => date ? new Date(date).toLocaleDateString() : 'Unavailable';
const formatCounts = (counts) => counts
  ? `${counts.completed} completed · ${counts.pending} pending · ${counts.rejected} rejected${counts.approved ? ` · ${counts.approved} approved` : ''}`
  : 'Counts unavailable';
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code) => code ? countryNames.of(code) || code : 'Unknown';
const withdrawalEligibilityLabel = {
  ELIGIBLE: 'Eligible',
  EMAIL_VERIFICATION_REQUIRED: 'Email verification required',
  KYC_REQUIRED: 'KYC required',
  WALLET_MISSING: 'No wallet',
  PROFIT_LOCKED: 'Profit lock',
};
const formatCountdown = (milliseconds) => {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
};

const AnnouncementPreviewDialog = ({ audience, title, message, onClose }) => {
  const queryClient = useQueryClient();
  const audienceLabel = audience === 'all' ? 'all registered users' : 'KYC-approved users';
  const storageKey = `announcement-attempt:${audience}:${title}:${message}`;
  const [savedAttempt] = useState(() => sessionStorage.getItem(storageKey));
  const [requestId] = useState(() => savedAttempt || crypto.randomUUID());
  const [confirmed, setConfirmed] = useState(false);
  const [dispatchId, setDispatchId] = useState('');
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(Boolean(savedAttempt));
  const { data: status, isError, refetch } = useQuery({
    queryKey: ['announcement-dispatch', dispatchId],
    queryFn: async () => (await axiosInstance.get(`/admin/announcements/${dispatchId}`)).data.data,
    enabled: Boolean(dispatchId),
    refetchInterval: 5000,
  });
  const send = useMutation({
    mutationFn: async () => (await axiosInstance.post('/admin/announcements', {
      requestId, audience, title, message,
    })).data,
    onSuccess: (response) => {
      sessionStorage.removeItem(storageKey);
      setDispatchId(response.data.id);
      setError('');
      setUncertain(false);
      queryClient.invalidateQueries({ queryKey: ['announcement-dispatches'] });
    },
    onError: (requestError) => {
      const unknown = !requestError.response || requestError.response.status >= 500;
      setUncertain(unknown);
      if (!unknown) sessionStorage.removeItem(storageKey);
      setError(unknown
        ? 'The result is unknown. Retry this same request to check without creating a duplicate announcement.'
        : (requestError.response?.data?.error || 'Could not queue the announcement.'));
    },
  });
  const close = () => {
    if (uncertain && !window.confirm('The result is unknown. Retry the same request or check recent announcements before starting another. Close anyway?')) return;
    queryClient.invalidateQueries({ queryKey: ['announcement-dispatches'] });
    onClose();
  };
  const finished = status && status.pending === 0 && status.processing === 0;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="announcement-preview-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-cyan-800/60 bg-[#0b1322] p-5 sm:p-6">
        <h2 id="announcement-preview-title" className="text-lg font-bold text-white">Preview announcement</h2>
        <p className="mt-2 text-sm text-cyan-200">Recipients: {audienceLabel}</p>
        <p className="mt-2 text-xs text-slate-400">After confirmation, this queues a MonexaFX inbox notification and email for each selected account. Mobile push depends on device setup. Email receipt is not guaranteed.</p>
        <div className="mt-4 rounded-xl border border-slate-700 bg-white p-5 text-slate-800">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-cyan-700">EMAIL PREVIEW · MONEXAFX</p>
          <h3 className="mt-3 text-lg font-bold">{title}</h3>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{message}</p>
          <p className="mt-4 text-xs text-slate-500">Open MonexaFX to view your account.</p>
        </div>
        <div className="mt-3 rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300">
          <strong className="text-white">IN-APP NOTIFICATION</strong>
          <p className="mt-1 break-words">{message}</p>
        </div>
        {!dispatchId && <label className="mt-4 flex items-start gap-2 text-xs text-slate-300"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={send.isPending} className="mt-0.5" /> I checked the message and recipient group and authorize sending this announcement.</label>}
        {(error || savedAttempt) && !dispatchId && <p role="alert" className="mt-3 text-xs text-rose-300">{error || 'A previous attempt has an unknown result. Confirm and retry the same request; check recent announcements before starting a new one.'}</p>}
        {isError && <p role="alert" className="mt-3 text-xs text-rose-300">Could not load delivery status. <button type="button" onClick={() => refetch()} className="underline">Retry</button></p>}
        {status && <div role="status" className="mt-4 rounded-xl border border-cyan-800 bg-cyan-950/30 p-3 text-xs leading-5 text-slate-200">
          <p>{finished ? 'Processing complete' : 'Queued for background processing'} · {status.done + status.skipped + status.unknown}/{status.total} processed</p>
          <p>Notifications created: {status.notifications} · Emails accepted by SMTP: {status.emailsAccepted}</p>
          <p>Notifications not confirmed: {status.done - status.notifications} · Emails not confirmed: {status.done - status.emailsAccepted} · Skipped: {status.skipped} · Unknown: {status.unknown}</p>
          <p className="text-slate-400">SMTP acceptance does not guarantee inbox delivery. Review unconfirmed and unknown outcomes before resending.</p>
        </div>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={close} disabled={send.isPending} className="rounded-xl border border-slate-600 px-4 py-2 text-xs font-bold text-slate-200 disabled:opacity-50">{dispatchId ? 'Close' : 'Cancel'}</button>
          {!dispatchId && <button type="button" disabled={!confirmed || send.isPending} onClick={() => { sessionStorage.setItem(storageKey, requestId); send.mutate(); }} className="rounded-xl bg-cyan-700 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-600 disabled:opacity-50">{send.isPending ? 'Queuing...' : uncertain ? 'Retry same request' : 'Confirm and send'}</button>}
        </div>
      </div>
    </div>
  );
};

const WithdrawalIssueDialog = ({ target, onClose }) => {
  const queryClient = useQueryClient();
  const storageKey = `withdrawal-issue-attempt:${target.withdrawalId || 'verified'}`;
  const [savedAttempt] = useState(() => localStorage.getItem(storageKey));
  const [requestId] = useState(() => savedAttempt || crypto.randomUUID());
  const [noticeId, setNoticeId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(Boolean(savedAttempt));
  const { data: status, isError, refetch } = useQuery({
    queryKey: ['withdrawal-issue-notice', noticeId],
    queryFn: async () => (await axiosInstance.get(`/admin/withdrawal-issue-notices/${noticeId}`)).data.data,
    enabled: Boolean(noticeId),
    refetchInterval: 5000,
  });
  const send = useMutation({
    mutationFn: async () => (await axiosInstance.post('/admin/withdrawal-issue-notices', {
      requestId, ...(target.withdrawalId ? { withdrawalId: target.withdrawalId } : {}),
    })).data.data,
    onSuccess: (data) => {
      localStorage.removeItem(storageKey);
      setNoticeId(data.id);
      setError('');
      setUncertain(false);
      queryClient.invalidateQueries({ queryKey: ['withdrawal-issue-notices'] });
    },
    onError: (err) => {
      const unknown = !err.response || err.response.status >= 500;
      setUncertain(unknown);
      if (!unknown) localStorage.removeItem(storageKey);
      setError(unknown ? 'The result is unknown. Retry this same request to check without sending a second notice.' : (err.response?.data?.error || 'Could not queue the notice.'));
    },
  });
  const close = () => {
    if (uncertain && !window.confirm('The result is unknown. Retry this request or check recent notices before sending again. Close anyway?')) return;
    queryClient.invalidateQueries({ queryKey: ['withdrawal-issue-notices'] });
    onClose();
  };
  const finished = status && status.pending === 0 && status.processing === 0;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="issue-notice-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-cyan-800/60 bg-[#0b1322] p-5 sm:p-6">
        <h2 id="issue-notice-title" className="text-lg font-bold text-white">Withdrawal technical issue notice</h2>
        <p className="mt-2 text-sm text-cyan-200">{target.withdrawalId ? `Recipient: ${target.name} (${target.email})` : 'Recipients: all KYC-approved users'}</p>
        <p className="mt-2 text-xs text-slate-400">This sends an account notification and an email. It does not approve, reject or block withdrawals.</p>
        <div className="mt-4 overflow-hidden rounded-xl border border-slate-700 bg-white text-slate-800">
          <img src="/withdrawal-issue-banner.png" alt="Technical maintenance illustration" className="w-full" />
          <div className="space-y-3 p-4 text-sm leading-relaxed">
            <h3 className="font-bold text-slate-900">Update on withdrawal processing</h3>
            <p>Dear {target.name || '[User Name]'},</p>
            <p>We are currently experiencing a technical issue affecting withdrawal processing on <a href="https://monexafx.com" target="_blank" rel="noopener noreferrer" className="text-cyan-700 underline">MonexaFX</a>. {target.withdrawalId && 'This may affect your pending withdrawal request.'}</p>
            <p>Our team is working to resolve the issue. We currently estimate that this may take <strong>2–5 days</strong>; this is an estimate, not a guaranteed completion time.</p>
            <p>We will share an update when more information is available. We apologize for the inconvenience and appreciate your patience.</p>
            <p>MonexaFX Team</p>
          </div>
        </div>
        <div className="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs leading-5 text-slate-300">
          <strong className="text-white">In-app notification:</strong> Hi {target.name || '[User Name]'}, {target.withdrawalId ? 'your withdrawal request may be affected by' : 'withdrawal processing is experiencing'} a technical issue. Estimated resolution: 2–5 days (not guaranteed). We will share updates.
        </div>
        {!noticeId && <label className="mt-4 flex items-start gap-2 text-xs text-slate-300"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={send.isPending} className="mt-0.5" /> I confirm there is an actual withdrawal processing issue and the estimated time is appropriate.</label>}
        {(error || savedAttempt) && !noticeId && <p role="alert" className="mt-3 text-xs text-rose-300">{error || 'A previous attempt has an unknown result. Confirm and retry the same request; check recent notices before starting another.'}</p>}
        {isError && <p role="alert" className="mt-3 text-xs text-rose-300">Could not load delivery status. <button type="button" onClick={() => refetch()} className="underline">Retry</button></p>}
        {status && <div role="status" className="mt-4 rounded-xl border border-cyan-800 bg-cyan-950/30 p-3 text-xs leading-5 text-slate-200">
          <p>{finished ? 'Processing complete' : 'Queued for background processing'} · {status.done + status.skipped + status.unknown}/{status.total} processed</p>
          <p>Notifications created: {status.notifications} · Emails accepted by SMTP: {status.emailsAccepted}</p>
          <p>Notifications not confirmed: {status.done - status.notifications} · Emails not confirmed: {status.done - status.emailsAccepted} · Skipped: {status.skipped} · Unknown: {status.unknown}</p>
          <p className="text-slate-400">SMTP acceptance does not guarantee inbox delivery. Unconfirmed and unknown outcomes require review before resending.</p>
        </div>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={close} disabled={send.isPending} className="rounded-xl border border-slate-600 px-4 py-2 text-xs font-bold text-slate-200 disabled:opacity-50">{noticeId ? 'Close' : 'Cancel'}</button>
          {!noticeId && <button type="button" disabled={!confirmed || send.isPending} onClick={() => { localStorage.setItem(storageKey, requestId); send.mutate(); }} className="rounded-xl bg-cyan-700 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-600 disabled:opacity-50">{send.isPending ? 'Queuing...' : uncertain ? 'Retry same request' : 'Confirm and send'}</button>}
        </div>
      </div>
    </div>
  );
};

const AdminDashboard = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const logout = useAuthStore((state) => state.logout);
  const user = useAuthStore((state) => state.user);
  const updateUser = useAuthStore((state) => state.updateUser);
  const { isMaintenanceMode, toggleMaintenanceMode } = useSystemStore();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [toastMsg, setToastMsg] = useState('');
  const [processingId, setProcessingId] = useState(null);
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementMessage, setAnnouncementMessage] = useState('');
  const [announcementPreviewAudience, setAnnouncementPreviewAudience] = useState('');
  const [issueTarget, setIssueTarget] = useState(null);
  const { data: issueHistory, isError: issueHistoryError, refetch: retryIssueHistory } = useQuery({
    queryKey: ['withdrawal-issue-notices'],
    queryFn: async () => (await axiosInstance.get('/admin/withdrawal-issue-notices')).data.data,
    enabled: activeTab === 'announcements',
    refetchInterval: activeTab === 'announcements' ? 10000 : false,
  });
  const { data: announcementHistory, isError: announcementHistoryError, refetch: retryAnnouncementHistory } = useQuery({
    queryKey: ['announcement-dispatches'],
    queryFn: async () => (await axiosInstance.get('/admin/announcements')).data.data,
    enabled: activeTab === 'announcements',
    refetchInterval: activeTab === 'announcements' ? 10000 : false,
  });

  // KYC Review States
  const [selectedKycUser, setSelectedKycUser] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [kycTab, setKycTab] = useState('pending');
  const [verifiedKycPage, setVerifiedKycPage] = useState(1);

  // User Directory Search & Filter States
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('ALL');
  const [userCountryFilter, setUserCountryFilter] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [planFilter, setPlanFilter] = useState('ALL');
  const [planPage, setPlanPage] = useState(1);
  const [selectedDeleteUser, setSelectedDeleteUser] = useState(null);
  const [deleteConfirmationEmail, setDeleteConfirmationEmail] = useState('');
  const [deductionUser, setDeductionUser] = useState(null);
  const [deductionAmount, setDeductionAmount] = useState('');
  const [deductionReason, setDeductionReason] = useState('');
  const [deductionEmail, setDeductionEmail] = useState('');
  const [deductionAttempt, setDeductionAttempt] = useState(null);
  const [ledgerSearchQuery, setLedgerSearchQuery] = useState('');
  const [selectedLedgerUserId, setSelectedLedgerUserId] = useState('');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerType, setLedgerType] = useState('');
  const [depositEdits, setDepositEdits] = useState({});
  const [expandedReferralUserId, setExpandedReferralUserId] = useState('');
  const [clockNow, setClockNow] = useState(0);

  // Admin Profile Form States
  const [adminName, setAdminName] = useState(user?.name || '');
  const [adminEmail, setAdminEmail] = useState(user?.email || '');
  const [savingAdminProfile, setSavingAdminProfile] = useState(false);

  // Admin Password Form States
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  // 1. Fetch system metrics
  const { data: statsData, isLoading: loadingStats } = useQuery({
    queryKey: ['adminStats'],
    queryFn: async () => {
      const res = await axiosInstance.get('/admin/stats');
      return res.data.data;
    },
  });

  const { data: userOverview, isLoading: loadingUserOverview, isError: userOverviewError } = useQuery({
    queryKey: ['adminUserOverview', userSearchQuery, userStatusFilter, userCountryFilter, userPage],
    queryFn: async () => {
      const res = await axiosInstance.get('/admin/user-overview', {
        params: { search: userSearchQuery, status: userStatusFilter, page: userPage, ...(userCountryFilter ? { country: userCountryFilter } : {}) },
      });
      return res.data.data;
    },
    enabled: activeTab === 'users',
    refetchInterval: activeTab === 'users' ? 15000 : false,
  });

  const { data: countryCounts, isLoading: loadingCountries, isError: countryCountsError } = useQuery({
    queryKey: ['adminCountryCounts'],
    queryFn: async () => {
      const res = await axiosInstance.get('/admin/country-counts');
      return res.data.data.countries;
    },
    enabled: activeTab === 'overview',
  });

  const { data: planReport, isLoading: loadingPlanReport, isError: planReportError, refetch: refetchPlanReport } = useQuery({
    queryKey: ['adminPlanReport', planFilter, planPage],
    queryFn: async () => (await axiosInstance.get('/admin/plan-report', {
      params: { plan: planFilter, page: planPage },
    })).data.data,
    enabled: activeTab === 'plans',
  });

  const {
    data: adminReferralCode,
    isLoading: loadingAdminReferralCode,
    isError: adminReferralCodeError,
  } = useQuery({
    queryKey: ['adminReferralCode'],
    queryFn: async () => {
      const res = await axiosInstance.get('/admin/referral-code');
      return res.data.data.referralCode;
    },
  });

  const {
    data: ledgerUsers = [],
    isLoading: loadingLedgerUsers,
    isError: ledgerUsersError,
  } = useQuery({
    queryKey: ['adminFinancialLedgerUsers'],
    queryFn: async () => {
      const res = await axiosInstance.get('/admin/financial-ledger/users');
      return res.data.data;
    },
    enabled: activeTab === 'ledger',
  });

  const {
    data: selectedLedger,
    isLoading: loadingSelectedLedger,
    isError: selectedLedgerError,
  } = useQuery({
    queryKey: ['adminFinancialLedgerUser', selectedLedgerUserId, ledgerPage, ledgerType],
    queryFn: async () => {
      const res = await axiosInstance.get(
        `/admin/financial-ledger/users/${selectedLedgerUserId}`,
        { params: { page: ledgerPage, ...(ledgerType ? { type: ledgerType } : {}) } }
      );
      return res.data.data;
    },
    enabled: activeTab === 'ledger' && Boolean(selectedLedgerUserId),
    refetchInterval: activeTab === 'ledger' && selectedLedgerUserId ? 15000 : false,
  });

  const {
    data: referralRankings = [],
    isLoading: loadingReferralRankings,
    isError: referralRankingsError,
  } = useQuery({
    queryKey: ['adminReferralRankings'],
    queryFn: async () => {
      const res = await axiosInstance.get('/admin/referral-rankings');
      return res.data.data;
    },
    enabled: activeTab === 'referrals',
  });

  useEffect(() => {
    if (activeTab !== 'ledger' || !selectedLedgerUserId) return undefined;
    const intervalId = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [activeTab, selectedLedgerUserId]);

  // 2. Fetch pending withdrawals
  const { data: pendingWithdrawals, isLoading: loadingWithdrawals, isError: withdrawalsError } = useQuery({
    queryKey: ['pendingWithdrawals'],
    queryFn: async () => {
      const res = await axiosInstance.get('/admin/withdrawals/pending');
      return res.data.data;
    },
  });

  // 3. Fetch pending deposits
  const { data: pendingDeposits, isLoading: loadingDeposits, isError: depositsError } = useQuery({
    queryKey: ['pendingDeposits'],
    queryFn: async () => {
      const res = await axiosInstance.get('/admin/deposits/pending');
      return res.data.data;
    },
  });

  // 4. Fetch pending KYC submissions
  const { data: pendingKycs, isLoading: loadingKycs, isError: pendingKycsError } = useQuery({
    queryKey: ['adminPendingKycs'],
    queryFn: async () => {
      const res = await axiosInstance.get('/kyc/admin/pending');
      return res.data.data;
    },
  });

  const { data: verifiedKycs, isLoading: loadingVerifiedKycs, isError: verifiedKycsError } = useQuery({
    queryKey: ['adminVerifiedKycs', verifiedKycPage],
    queryFn: async () => {
      const res = await axiosInstance.get('/kyc/admin/verified', { params: { page: verifiedKycPage } });
      return res.data.data;
    },
    enabled: activeTab === 'kyc' && kycTab === 'verified',
  });

  // Withdrawal Action Mutation
  const withdrawalActionMutation = useMutation({
    mutationFn: async ({ id, action }) => {
      setProcessingId(id);
      const res = await axiosInstance.put(`/admin/withdrawals/${id}/action`, { action });
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['pendingWithdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['adminStats'] });
      queryClient.invalidateQueries({ queryKey: ['adminUserOverview'] });
      queryClient.invalidateQueries({ queryKey: ['adminFinancialLedgerUsers'] });
      queryClient.invalidateQueries({ queryKey: ['adminFinancialLedgerUser'] });
      showToast(data.message);
      setProcessingId(null);
    },
    onError: (err) => {
      showToast(err.response?.data?.error || 'Failed to process withdrawal action');
      setProcessingId(null);
    },
  });

  // Deposit Action Mutation
  const depositActionMutation = useMutation({
    mutationFn: async ({ id, action, correctedAmount, correctionReason, extraCredit }) => {
      setProcessingId(id);
      const res = await axiosInstance.put(`/admin/deposits/${id}/action`, {
        action, ...(correctedAmount !== undefined ? { correctedAmount, correctionReason } : {}),
        ...(extraCredit !== undefined ? { extraCredit } : {}),
      });
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['pendingDeposits'] });
      queryClient.invalidateQueries({ queryKey: ['adminStats'] });
      queryClient.invalidateQueries({ queryKey: ['adminUserOverview'] });
      queryClient.invalidateQueries({ queryKey: ['adminFinancialLedgerUsers'] });
      queryClient.invalidateQueries({ queryKey: ['adminFinancialLedgerUser'] });
      showToast(data.message);
      setProcessingId(null);
      setDepositEdits({});
    },
    onError: (err) => {
      showToast(err.response?.data?.error || 'Failed to process deposit action');
      setProcessingId(null);
    },
  });

  // KYC Review Mutation
  const kycReviewMutation = useMutation({
    mutationFn: async ({ userId, action, reason }) => {
      const res = await axiosInstance.put(`/kyc/admin/${userId}/review`, {
        action,
        rejectionReason: reason,
      });
      return res.data;
    },
    onSuccess: (data) => {
      showToast(data.message || 'KYC decision recorded!');
      queryClient.invalidateQueries({ queryKey: ['adminPendingKycs'] });
      queryClient.invalidateQueries({ queryKey: ['adminVerifiedKycs'] });
      queryClient.invalidateQueries({ queryKey: ['adminUserOverview'] });
      setRejectModalOpen(false);
      setSelectedKycUser(null);
      setRejectionReason('');
    },
    onError: (err) => {
      showToast(err.response?.data?.error || 'Failed to record KYC decision');
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: async ({ userId, confirmEmail }) => {
      const res = await axiosInstance.delete(`/admin/users/${userId}`, { data: { confirmEmail } });
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['adminStats'] });
      queryClient.invalidateQueries({ queryKey: ['adminUserOverview'] });
      queryClient.invalidateQueries({ queryKey: ['adminCountryCounts'] });
      queryClient.invalidateQueries({ queryKey: ['pendingDeposits'] });
      queryClient.invalidateQueries({ queryKey: ['pendingWithdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['adminPendingKycs'] });
      showToast(data.message || 'User account and linked data permanently deleted.');
      setSelectedDeleteUser(null);
      setDeleteConfirmationEmail('');
    },
    onError: (err) => {
      showToast(err.response?.data?.error || 'Failed to permanently delete the user.');
    },
  });

  const deductionMutation = useMutation({
    mutationFn: async (attempt) => {
      const res = await axiosInstance.post(`/admin/users/${attempt.userId}/investment-deduction`, attempt);
      return res.data;
    },
    onSuccess: (data) => {
      for (const key of ['adminStats', 'adminUserOverview', 'adminFinancialLedgerUsers', 'adminFinancialLedgerUser', 'adminReferralRankings']) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      showToast(data.message);
      setDeductionUser(null);
      setDeductionAttempt(null);
    },
    onError: (error) => {
      if (error.response && error.response.status >= 400 && error.response.status < 500) {
        setDeductionAttempt(null);
        showToast(error.response.data?.error || 'Deduction was rejected.');
      } else {
        showToast('Result unknown. Retry this same request or check history before starting another.');
      }
    },
  });

  const submitDeduction = (event) => {
    event.preventDefault();
    if (deductionAttempt) {
      deductionMutation.mutate(deductionAttempt);
      return;
    }
    if (!window.confirm(`Deduct $${deductionAmount} USDT from ${deductionUser.email}'s investment? This changes real funds.`)) return;
    const requestId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const attempt = { userId: deductionUser.userId, requestId, amount: deductionAmount, reason: deductionReason.trim() };
    setDeductionAttempt(attempt);
    deductionMutation.mutate(attempt);
  };

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  const handleCopyAdminReferralCode = async () => {
    if (!adminReferralCode) return;
    try {
      await navigator.clipboard.writeText(adminReferralCode);
      showToast('Admin referral code copied!');
    } catch {
      showToast('Could not copy the admin referral code.');
    }
  };

  const handleLogout = () => {
    if (logout) logout();
    navigate('/login');
  };

  const handleUpdateAdminProfile = async (e) => {
    e.preventDefault();
    setSavingAdminProfile(true);
    try {
      const res = await axiosInstance.put('/user/profile', { name: adminName, email: adminEmail });
      if (updateUser && res.data?.data) {
        updateUser(res.data.data);
      }
      showToast('Admin profile updated successfully!');
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to update admin profile');
    } finally {
      setSavingAdminProfile(false);
    }
  };

  const handleChangeAdminPassword = async (e) => {
    e.preventDefault();
    setChangingPassword(true);
    try {
      await axiosInstance.put('/user/change-password', {
        currentPassword,
        newPassword,
      });
      showToast('Admin password changed successfully!');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to change admin password');
    } finally {
      setChangingPassword(false);
    }
  };

  const metrics = statsData?.metrics;
  const overviewUsers = userOverview?.users || [];
  const filteredLedgerUsers = ledgerUsers.filter((ledgerUser) => (
    ledgerUser.name.toLowerCase().includes(ledgerSearchQuery.toLowerCase())
    || ledgerUser.email.toLowerCase().includes(ledgerSearchQuery.toLowerCase())
  ));
  const profitTimer = selectedLedger?.summary?.profitTimer;
  const profitTimeRemaining = profitTimer?.nextProfitAt
    ? new Date(profitTimer.nextProfitAt).getTime() - clockNow
    : null;

  return (
    <div className="min-h-screen bg-[#060a12] text-slate-100 flex flex-col relative pb-20 md:pb-6">
      <Navbar
        isMobileSidebarOpen={sidebarOpen}
        onMobileSidebarToggle={() => setSidebarOpen((open) => !open)}
      />

      <div className="max-w-7xl mx-auto w-full flex gap-6 px-4 py-6 md:px-8 flex-1">
        <Sidebar
          isOpen={sidebarOpen}
          onCloseSidebar={() => setSidebarOpen(false)}
          onLogout={handleLogout}
          activeTab={activeTab}
          setActiveTab={(tab) => {
            if (tab === 'ledger') setClockNow(Date.now());
            setActiveTab(tab);
          }}
          pendingWithdrawalsCount={metrics?.pendingWithdrawalsCount || 0}
          pendingKycCount={pendingKycs?.length || 0}
          pendingDepositsCount={metrics?.pendingDepositsCount || pendingDeposits?.length || 0}
        />

        <main className="flex-1 min-w-0">
          {/* Header Banner */}
          <div className="relative overflow-hidden rounded-2xl neon-card p-6 mb-6 border border-purple-500/30">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-purple-400">System Administration</span>
                  <span className="bg-purple-900/50 text-purple-300 text-[10px] px-2 py-0.5 rounded-full border border-purple-700">Executive Control</span>
                </div>
                <h1 className="text-2xl md:text-3xl font-extrabold text-white flex items-center gap-2">
                  <ShieldCheck className="w-7 h-7 text-purple-400" /> Executive Control Center
                </h1>
                <p className="text-xs md:text-sm text-slate-400 mt-1">
                  MonexaFX live liquidity metrics, user directory, KYC queue, deposit audit, and cashout authorization.
                </p>
              </div>

              <button
                onClick={() => toggleMaintenanceMode()}
                className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border transition ${
                  isMaintenanceMode
                    ? 'bg-rose-950/80 border-rose-800 text-rose-300'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                <Power className="w-4 h-4" />
                <span>{isMaintenanceMode ? 'Maintenance Mode: ON' : 'Toggle Maintenance'}</span>
              </button>
            </div>
          </div>

          <div hidden={activeTab !== 'profit-control'}>
            <ProfitControlPanel active={activeTab === 'profit-control'} />
          </div>

          {activeTab === 'plans' && (
            <section className="space-y-5" aria-labelledby="plan-report-title">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-cyan-400">Investment overview</p>
                <h2 id="plan-report-title" className="mt-1 text-xl font-bold text-white">Plan Report</h2>
                <p className="mt-1 text-xs text-slate-400">Current investment and completed deposits are separate figures. Existing accounts without a plan are counted as Macro.</p>
              </div>
              {loadingPlanReport ? <p role="status" className="text-sm text-slate-400">Loading plan report...</p> : planReportError ? (
                <div role="alert" className="rounded-xl border border-rose-800 bg-rose-950/30 p-4 text-sm text-rose-200">
                  Could not load the plan report.{' '}
                  <button type="button" className="underline" onClick={() => refetchPlanReport()}>Retry</button>
                </div>
              ) : planReport && (
                <>
                  <div className="grid gap-4 md:grid-cols-2">
                    {['MICRO', 'MACRO'].map((planName) => {
                      const total = planReport.totals[planName];
                      return (
                        <article key={planName} className="rounded-2xl border border-slate-700 bg-slate-900/70 p-5">
                          <h3 className="text-sm font-bold tracking-wider text-cyan-300">{planName} PLAN</h3>
                          <p className="mt-3 text-2xl font-bold text-white">{formatUsdt(total.investment)}</p>
                          <p className="text-xs text-slate-400">Current investment{total.unavailableWallets > 0 ? ' (incomplete)' : ''}</p>
                          <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-slate-300">
                            <p><strong className="block text-base text-white">{total.members}</strong> Members</p>
                            <p><strong className="block text-base text-white">{total.investors}</strong> Investors with balance</p>
                            <p><strong className="block text-base text-white">{total.completedDeposits}</strong> Completed deposits</p>
                            <p><strong className="block text-base text-white">{formatUsdt(total.completedDepositAmount)}</strong> Deposited total</p>
                          </div>
                          {total.unavailableWallets > 0 && <p role="alert" className="mt-3 text-xs text-amber-300">{total.unavailableWallets} wallet(s) unavailable or invalid; current investment total excludes them.</p>}
                        </article>
                      );
                    })}
                  </div>
                  {(planReport.totals.PENDING.members > 0 || planReport.totals.UNKNOWN.members > 0) && (
                    <p className="text-xs text-amber-300">Unselected: {planReport.totals.PENDING.members}; unknown plan: {planReport.totals.UNKNOWN.members}.</p>
                  )}
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-bold text-white">Members</h3>
                      <label className="text-xs text-slate-300">Plan{' '}
                        <select value={planFilter} onChange={(event) => { setPlanFilter(event.target.value); setPlanPage(1); }} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white">
                          <option value="ALL">All</option><option value="MICRO">Micro</option><option value="MACRO">Macro</option>
                          <option value="PENDING">Unselected</option><option value="UNKNOWN">Unknown</option>
                        </select>
                      </label>
                    </div>
                    <div className="overflow-x-auto" role="region" aria-label="Plan members" tabIndex={0}>
                      <table className="w-full min-w-[650px] text-left text-xs">
                        <thead className="text-slate-400"><tr><th className="p-2">Member</th><th className="p-2">Plan</th><th className="p-2">Investment</th><th className="p-2">Completed deposits</th><th className="p-2">Deposited total</th></tr></thead>
                        <tbody>{planReport.members.map((member) => (
                          <tr key={member._id} className="border-t border-slate-800 text-slate-300">
                            <td className="p-2"><span className="block font-semibold text-white">{member.name}</span>{member.email}</td>
                            <td className="p-2">{member.plan}</td>
                            <td className="p-2">{member.investment == null ? 'Unavailable' : formatUsdt(member.investment)}</td>
                            <td className="p-2">{member.completedDeposits}</td><td className="p-2">{formatUsdt(member.completedDepositAmount)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                      {planReport.members.length === 0 && <p className="p-4 text-center text-xs text-slate-400">No members found.</p>}
                    </div>
                    <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
                      <span>{planReport.pagination.total} members · Page {planReport.pagination.page} of {Math.max(1, planReport.pagination.pages)}</span>
                      <div className="flex gap-2">
                        <button type="button" disabled={planPage <= 1} onClick={() => setPlanPage((page) => page - 1)} className="rounded border border-slate-700 px-3 py-2 disabled:opacity-40">Previous</button>
                        <button type="button" disabled={planPage >= planReport.pagination.pages} onClick={() => setPlanPage((page) => page + 1)} className="rounded border border-slate-700 px-3 py-2 disabled:opacity-40">Next</button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* TAB 1: EXECUTIVE OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                  title="Total Registered Users"
                  value={loadingStats ? '...' : (metrics?.totalUsers || 0).toString()}
                  unit="Users"
                  icon={Users}
                  subText="Registered Clients"
                  badgeText="Total"
                />
                <StatCard
                  title="Current Main Balance"
                  value={`$${loadingStats ? '...' : (metrics?.totalLiquidity?.toFixed(2) || '0.00')}`}
                  unit="USDT"
                  icon={Vault}
                  subText="Wallet principal balances"
                  badgeText="Principal"
                  accentColor="cyan"
                />
                <StatCard
                  title="Total Wallet Balance"
                  value={`$${loadingStats ? '...' : (metrics?.totalWithdrawableBalance?.toFixed(2) || '0.00')}`}
                  unit="USDT"
                  icon={Wallet}
                  subText="Principal + profit + referral"
                  badgeText="Before eligibility"
                  accentColor="emerald"
                />
                <StatCard
                  title="20% Platform Revenue"
                  value={`$${loadingStats ? '...' : (metrics?.totalPlatformFeesCollected?.toFixed(2) || '0.00')}`}
                  unit="USDT"
                  icon={ArrowUpRight}
                  subText="Fee Collections"
                  badgeText="Revenue"
                  highlight
                />
              </div>

              <div className="neon-card p-4 sm:p-6 rounded-2xl border border-slate-800">
                <h3 className="text-base font-bold text-white mb-4">User Investment Segmentation</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-slate-900/60 p-4 rounded-xl border border-emerald-900/40">
                    <span className="text-xs text-slate-400">Meets Plan Minimum</span>
                    <div className="text-xl font-extrabold text-emerald-400 mt-1">
                      {metrics?.segmentation?.fullyInvestedCount || 0} Users
                    </div>
                  </div>

                  <div className="bg-slate-900/60 p-4 rounded-xl border border-amber-900/40">
                    <span className="text-xs text-slate-400">Below Plan Minimum</span>
                    <div className="text-xl font-extrabold text-amber-400 mt-1">
                      {metrics?.segmentation?.partiallyInvestedCount || 0} Users
                    </div>
                  </div>

                  <div className="bg-slate-900/60 p-4 rounded-xl border border-rose-900/40">
                    <span className="text-xs text-slate-400">Uninvested ($0)</span>
                    <div className="text-xl font-extrabold text-rose-400 mt-1">
                      {metrics?.segmentation?.zeroInvestedCount || 0} Users
                    </div>
                  </div>
                </div>
              </div>
              <section className="neon-card p-4 sm:p-6 rounded-2xl border border-slate-800">
                <div className="mb-4">
                  <h3 className="text-base font-bold text-white">Users by country</h3>
                  <p className="mt-1 text-xs text-slate-400">Select a registered country to view its users. This is not their current location.</p>
                </div>
                {loadingCountries ? <p className="text-sm text-slate-400">Loading countries...</p>
                  : countryCountsError ? <p role="alert" className="text-sm text-rose-400">Could not load country counts.</p>
                    : !countryCounts?.length ? <p className="text-sm text-slate-400">No registered clients yet.</p>
                      : <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {countryCounts.map(({ country, count }) => (
                          <li key={country || 'unknown'}>
                            <button
                              type="button"
                              onClick={() => {
                                setUserCountryFilter(country || 'UNKNOWN');
                                setUserSearchQuery('');
                                setUserStatusFilter('ALL');
                                setUserPage(1);
                                setActiveTab('users');
                              }}
                              aria-label={`View ${countryName(country)} users (${count})`}
                              className="group flex w-full items-center justify-between gap-3 rounded-xl border border-slate-700/60 bg-slate-900/50 px-4 py-3 text-left text-sm transition hover:border-cyan-600 hover:bg-cyan-950/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
                            >
                              <span className="min-w-0 truncate text-slate-300 group-hover:text-white">{countryName(country)}{country && <span className="ml-2 text-xs text-slate-500">{country}</span>}</span>
                              <span className="flex shrink-0 items-center gap-2 font-bold tabular-nums text-cyan-300">{count}<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></span>
                            </button>
                          </li>
                        ))}
                      </ul>}
              </section>
            </div>
          )}

          {activeTab === 'ledger' && (
            <div className="space-y-6">
              <section className="neon-card p-6 rounded-2xl border border-slate-800">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-white flex items-center gap-2">
                      <Wallet className="w-5 h-5 text-emerald-400" /> User Financial Report
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      Search by name or email, then select a user to see past activity, current balances and future estimates.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={ledgerSearchQuery}
                      onChange={(event) => setLedgerSearchQuery(event.target.value)}
                      placeholder="Search user name or email..."
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                {loadingLedgerUsers ? (
                  <div className="py-10 text-center text-slate-400">Loading user financial records...</div>
                ) : ledgerUsersError ? (
                  <div role="alert" className="py-10 text-center text-rose-400">
                    Could not load the financial ledger. Refresh and try again.
                  </div>
                ) : filteredLedgerUsers.length === 0 ? (
                  <div className="py-10 text-center text-slate-500">No users match this search.</div>
                ) : (
                  <ul className="mt-5 grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                    {filteredLedgerUsers.map((ledgerUser) => (
                      <li key={ledgerUser.userId}>
                        <button
                          type="button"
                          aria-pressed={selectedLedgerUserId === ledgerUser.userId}
                          onClick={() => {
                            setSelectedLedgerUserId(ledgerUser.userId);
                            setLedgerPage(1);
                            setLedgerType('');
                            setClockNow(Date.now());
                          }}
                          className={`w-full rounded-xl border p-3 text-left transition ${selectedLedgerUserId === ledgerUser.userId ? 'border-cyan-500 bg-cyan-950/40' : 'border-slate-700 bg-slate-950/50 hover:border-cyan-800'}`}
                        >
                          <span className="block truncate text-sm font-semibold text-white">{ledgerUser.name}</span>
                          <span className="mt-1 block truncate text-xs text-slate-400">{ledgerUser.email}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {selectedLedgerUserId && (
                <section className="neon-card p-6 rounded-2xl border border-slate-800">
                  {loadingSelectedLedger ? (
                    <div className="py-8 text-center text-slate-400">Loading selected user ledger...</div>
                  ) : selectedLedgerError ? (
                    <div role="alert" className="py-8 text-center text-rose-400">
                      Could not load this user's transaction history.
                    </div>
                  ) : selectedLedger ? (
                    <>
                      <div className="mb-5">
                        <h3 className="text-base font-bold text-white">
                          {selectedLedger.user.name} — account breakdown
                        </h3>
                        <p className="text-xs text-slate-400">{selectedLedger.user.email} · Joined {formatDate(selectedLedger.user.createdAt)}</p>
                      </div>
                      <UserFinancialReport report={selectedLedger} />

                      <div className="mt-4 rounded-xl border border-cyan-900/50 bg-cyan-950/20 p-4">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <h4 className="text-xs font-bold text-white">Daily stepped profit timer</h4>
                            <p className="mt-1 text-[11px] text-slate-400">
                              Timer is based on the approved investment balance and the backend profit schedule.
                            </p>
                          </div>
                          {profitTimer?.remainingToThreshold > 0 ? (
                            <div className="text-sm font-bold text-amber-300">
                              Paused · {formatUsdt(profitTimer.remainingToThreshold)} needed to reach ${profitTimer.threshold}
                            </div>
                          ) : profitTimer?.isPaused ? (
                            <div className="text-sm font-bold text-amber-300">Timer paused</div>
                          ) : profitTimeRemaining === null ? (
                            <div className="text-sm font-bold text-amber-300">Timer schedule unavailable</div>
                          ) : profitTimeRemaining > 0 ? (
                            <div className="text-lg font-extrabold tabular-nums text-cyan-300">
                              Next profit in {formatCountdown(profitTimeRemaining)}
                            </div>
                          ) : (
                            <div className="text-sm font-bold text-emerald-300">
                              Profit due · processing by the yield scheduler
                            </div>
                          )}
                        </div>
                        {profitTimer?.nextProfitAt && (
                          <p className="mt-2 text-[10px] text-slate-500">
                            Scheduled at {new Date(profitTimer.nextProfitAt).toLocaleString()}
                          </p>
                        )}
                      </div>

                      <div className="mt-6">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                          <h4 className="text-sm font-bold text-white">Transaction history</h4>
                          <label className="flex items-center gap-2 text-xs text-slate-400">
                            Show
                            <select value={ledgerType} onChange={(event) => { setLedgerType(event.target.value); setLedgerPage(1); }} className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-200">
                              <option value="">All transactions</option>
                              <option value="DEPOSIT">Deposits</option>
                              <option value="WITHDRAWAL_REQUEST">Withdrawal requests</option>
                              <option value="ADMIN_INVESTMENT_DEDUCTION">Admin investment deductions</option>
                              <option value="PLAN_CONVERSION">Plan conversions</option>
                              <option value="DAILY_YIELD">Investment profit</option>
                              <option value="REFERRAL_DIRECT_BONUS">Direct referral bonuses</option>
                              <option value="REFERRAL_DAILY_PASSIVE">Daily referral rewards</option>
                            </select>
                          </label>
                        </div>
                        {selectedLedger.transactions.length === 0 ? (
                          <p className="py-6 text-center text-xs text-slate-500">No transactions recorded for this user.</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[760px] text-left text-xs">
                              <thead>
                                <tr className="border-b border-slate-800 text-slate-400">
                                  <th className="px-3 py-3">Date</th>
                                  <th className="px-3 py-3">Type</th>
                                  <th className="px-3 py-3">Amount</th>
                                  <th className="px-3 py-3">Status</th>
                                  <th className="px-3 py-3">Description</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/60">
                                {selectedLedger.transactions.map((transaction) => (
                                  <tr key={transaction._id}>
                                    <td className="whitespace-nowrap px-3 py-3 text-slate-400">
                                      {new Date(transaction.createdAt).toLocaleString()}
                                    </td>
                                    <td className="px-3 py-3 text-slate-200">{transaction.type.replace(/_/g, ' ')}</td>
                                    <td className="px-3 py-3 font-semibold text-white">
                                      {formatUsdt(transaction.amount)}
                                      {transaction.originalSubmittedAmount != null && (
                                        <div className="mt-1 text-[10px] font-normal text-amber-300">Submitted {formatUsdt(transaction.originalSubmittedAmount)} · corrected</div>
                                      )}
                                      {transaction.depositExtraCredit > 0 && <div className="mt-1 text-[10px] font-normal text-cyan-300">Extra investment credit {formatUsdt(transaction.depositExtraCredit)}</div>}
                                    </td>
                                    <td className="px-3 py-3 text-slate-300">{['DAILY_YIELD', 'REFERRAL_DIRECT_BONUS', 'REFERRAL_DAILY_PASSIVE'].includes(transaction.type) ? 'RECORDED CREDIT' : transaction.status}</td>
                                    <td className="max-w-sm px-3 py-3 text-slate-400">
                                      {transaction.description || transaction.paymentMethod || '—'}
                                      {transaction.depositCorrectionReason && <div className="mt-1 text-amber-300">Correction: {transaction.depositCorrectionReason}</div>}
                                      {transaction.depositCorrectedAt && <div className="mt-1 text-[10px] text-slate-500">Reviewed {new Date(transaction.depositCorrectedAt).toLocaleString()} · {transaction.depositCorrectedBy?.name || 'Admin unavailable'}</div>}
                                      {transaction.depositExtraCreditAt && <div className="mt-1 text-[10px] text-slate-500">Extra credit by {transaction.depositExtraCreditBy?.name || 'Admin unavailable'} · {new Date(transaction.depositExtraCreditAt).toLocaleString()}</div>}
                                      {transaction.type === 'PLAN_CONVERSION' && (
                                        <div className="mt-1 text-cyan-300">
                                          Investment {formatUsdt(transaction.conversionMainBefore)} → {formatUsdt(transaction.conversionMainAfter)} · Profit {formatUsdt(transaction.conversionProfitBefore)} → {formatUsdt(transaction.conversionProfitAfter)}
                                        </div>
                                      )}
                                      {transaction.type === 'ADMIN_INVESTMENT_DEDUCTION' && (
                                        <div className="mt-1 text-amber-300">
                                          Reason: {transaction.deductionReason} · By {transaction.deductionBy?.name || 'Admin unavailable'} · Investment {formatUsdt(transaction.deductionBalanceBefore)} → {formatUsdt(transaction.deductionBalanceAfter)}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {selectedLedger.pagination.pages > 1 && (
                          <div className="mt-4 flex items-center justify-between text-xs">
                            <button
                              type="button"
                              disabled={ledgerPage <= 1}
                              onClick={() => setLedgerPage((page) => page - 1)}
                              className="rounded-lg border border-slate-700 px-3 py-2 text-slate-300 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              Previous
                            </button>
                            <span className="text-slate-400">
                              Page {selectedLedger.pagination.page} of {selectedLedger.pagination.pages}
                            </span>
                            <button
                              type="button"
                              disabled={ledgerPage >= selectedLedger.pagination.pages}
                              onClick={() => setLedgerPage((page) => page + 1)}
                              className="rounded-lg border border-slate-700 px-3 py-2 text-slate-300 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              Next
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  ) : null}
                </section>
              )}
            </div>
          )}

          {activeTab === 'referrals' && (
            <section className="neon-card p-6 rounded-2xl border border-slate-800">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-amber-400" /> Referral Rankings
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Admin-only leaderboard: ranked by joined referrals, then deposited referrals, then referral earnings.
              </p>

              {loadingReferralRankings ? (
                <div className="py-10 text-center text-slate-400">Loading referral rankings...</div>
              ) : referralRankingsError ? (
                <div role="alert" className="py-10 text-center text-rose-400">
                  Could not load referral rankings. Refresh and try again.
                </div>
              ) : referralRankings.length === 0 ? (
                <div className="py-10 text-center text-slate-500">No member referral records found.</div>
              ) : (
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full min-w-[800px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="px-3 py-3">Rank</th>
                        <th className="px-3 py-3">Referrer</th>
                        <th className="px-3 py-3">Joined</th>
                        <th className="px-3 py-3">Deposited</th>
                        <th className="px-3 py-3">Referral deposits</th>
                        <th className="px-3 py-3">Referral earnings</th>
                        <th className="px-3 py-3">Members</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {referralRankings.map((ranking) => (
                        <Fragment key={ranking.userId}>
                          <tr className="hover:bg-slate-900/40">
                            <td className="px-3 py-3 font-bold text-amber-300">#{ranking.rank}</td>
                            <td className="px-3 py-3">
                              <div className="font-semibold text-white">{ranking.name}</div>
                              <div className="text-slate-400">{ranking.email}</div>
                            </td>
                            <td className="px-3 py-3 text-white">{ranking.joinedReferralCount}</td>
                            <td className="px-3 py-3 text-emerald-300">{ranking.depositedReferralCount}</td>
                            <td className="px-3 py-3 text-cyan-300">{formatUsdt(ranking.totalReferralDeposits)}</td>
                            <td className="px-3 py-3 text-amber-300">{formatUsdt(ranking.referralEarnings)}</td>
                            <td className="px-3 py-3">
                              <button
                                type="button"
                                onClick={() => setExpandedReferralUserId(
                                  expandedReferralUserId === ranking.userId ? '' : ranking.userId
                                )}
                                className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800"
                              >
                                {expandedReferralUserId === ranking.userId ? 'Hide members' : 'View members'}
                              </button>
                            </td>
                          </tr>
                          {expandedReferralUserId === ranking.userId && (
                            <tr>
                              <td colSpan={7} className="bg-slate-950/60 p-4">
                                {ranking.members.length === 0 ? (
                                  <p className="text-xs text-slate-500">No referred members.</p>
                                ) : (
                                  <div className="overflow-x-auto">
                                    <table className="w-full min-w-[620px] text-left text-xs">
                                      <thead>
                                        <tr className="text-slate-500">
                                          <th className="px-3 py-2">Member</th>
                                          <th className="px-3 py-2">Joined</th>
                                          <th className="px-3 py-2">Deposit status</th>
                                          <th className="px-3 py-2">Total deposits</th>
                                          <th className="px-3 py-2">Referral earned</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-800/60">
                                        {ranking.members.map((member) => (
                                          <tr key={member.userId}>
                                            <td className="px-3 py-2">
                                              <div className="text-slate-200">{member.name}</div>
                                              <div className="text-slate-500">{member.email}</div>
                                            </td>
                                            <td className="px-3 py-2 text-slate-400">
                                              {new Date(member.joinedAt).toLocaleDateString()}
                                            </td>
                                            <td className={member.deposited ? 'px-3 py-2 text-emerald-300' : 'px-3 py-2 text-slate-500'}>
                                              {member.deposited ? 'Deposited' : 'No completed deposit'}
                                            </td>
                                            <td className="px-3 py-2 text-cyan-300">{formatUsdt(member.totalDeposited)}</td>
                                            <td className="px-3 py-2 text-amber-300">{formatUsdt(member.referralEarned)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* TAB 2: KYC AUDIT QUEUE */}
          {activeTab === 'kyc' && (
            <div className="neon-card p-6 rounded-2xl border border-slate-800">
              <div className="mb-5 flex gap-2" aria-label="KYC sections">
                <button type="button" onClick={() => setKycTab('pending')} aria-pressed={kycTab === 'pending'} className={`rounded-xl px-4 py-2 text-xs font-bold ${kycTab === 'pending' ? 'bg-cyan-600 text-white' : 'border border-slate-700 text-slate-300'}`}>Pending</button>
                <button type="button" onClick={() => { setKycTab('verified'); setVerifiedKycPage(1); }} aria-pressed={kycTab === 'verified'} className={`rounded-xl px-4 py-2 text-xs font-bold ${kycTab === 'verified' ? 'bg-emerald-700 text-white' : 'border border-slate-700 text-slate-300'}`}>Verified</button>
              </div>
              {kycTab === 'pending' ? (
                <>
              <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-cyan-400" /> Pending KYC Verification Queue
              </h3>

              {loadingKycs ? (
                <div className="py-12 text-center text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                  <span>Loading pending verification submissions...</span>
                </div>
              ) : pendingKycsError ? (
                <p role="alert" className="py-6 text-center text-xs text-rose-400">Could not load pending KYC submissions.</p>
              ) : !pendingKycs || pendingKycs.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  No pending KYC submissions in the queue.
                </div>
              ) : (
                <div className="space-y-4">
                  {pendingKycs.map((u) => (
                    <div key={u._id} className="p-4 bg-slate-900/60 rounded-xl border border-slate-800 text-xs space-y-3">
                      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-slate-800 pb-3">
                        <div>
                          <span className="font-bold text-white text-sm block">{u.name}</span>
                          <span className="text-slate-400">{u.email}</span>
                        </div>
                        <div className="text-left sm:text-right">
                          <span className="text-cyan-400 font-bold block">{u.kycDetails?.documentType}</span>
                          <span className="text-slate-500 text-[11px]">ID: {u.kycDetails?.documentNumber}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <span className="text-[10px] text-slate-400 block mb-1 font-semibold">ID Front:</span>
                          <a href={u.kycDetails?.idFrontUrl} target="_blank" rel="noopener noreferrer" className="relative block group">
                            <img
                              src={u.kycDetails?.idFrontUrl}
                              alt="ID Front"
                              className="h-28 w-full object-cover rounded-lg border border-slate-700 group-hover:border-cyan-400 transition"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold gap-1 rounded-lg transition">
                              <ExternalLink className="w-3.5 h-3.5" /> Full View
                            </div>
                          </a>
                        </div>

                        <div>
                          <span className="text-[10px] text-slate-400 block mb-1 font-semibold">ID Back:</span>
                          <a href={u.kycDetails?.idBackUrl} target="_blank" rel="noopener noreferrer" className="relative block group">
                            <img
                              src={u.kycDetails?.idBackUrl}
                              alt="ID Back"
                              className="h-28 w-full object-cover rounded-lg border border-slate-700 group-hover:border-cyan-400 transition"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold gap-1 rounded-lg transition">
                              <ExternalLink className="w-3.5 h-3.5" /> Full View
                            </div>
                          </a>
                        </div>

                        <div>
                          <span className="text-[10px] text-slate-400 block mb-1 font-semibold">Live Selfie:</span>
                          <a href={u.kycDetails?.selfieUrl} target="_blank" rel="noopener noreferrer" className="relative block group">
                            <img
                              src={u.kycDetails?.selfieUrl}
                              alt="Live Selfie"
                              className="h-28 w-full object-cover rounded-lg border border-slate-700 group-hover:border-cyan-400 transition"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold gap-1 rounded-lg transition">
                              <ExternalLink className="w-3.5 h-3.5" /> Full View
                            </div>
                          </a>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-3 pt-2">
                        <button
                          onClick={() => {
                            setSelectedKycUser(u);
                            setRejectModalOpen(true);
                          }}
                          disabled={kycReviewMutation.isLoading}
                          className="px-4 py-2 rounded-xl bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-300 font-bold flex items-center gap-1.5 transition text-xs"
                        >
                          <XCircle className="w-4 h-4" /> Reject
                        </button>

                        <button
                          onClick={() => kycReviewMutation.mutate({ userId: u._id, action: 'APPROVE' })}
                          disabled={kycReviewMutation.isLoading}
                          className="px-4 py-2 rounded-xl bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-800 text-emerald-300 font-bold flex items-center gap-1.5 transition text-xs"
                        >
                          <CheckCircle className="w-4 h-4" /> Approve Client
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
                </>
              ) : (
                <section>
                  <h3 className="mb-1 flex items-center gap-2 text-base font-bold text-white"><ShieldCheck className="h-5 w-5 text-emerald-400" /> Verified KYC users</h3>
                  <p className="mb-5 text-xs text-slate-400">Approved accounts and their submitted verification details.</p>
                  {loadingVerifiedKycs ? <p className="py-6 text-center text-xs text-slate-400">Loading verified users...</p>
                    : verifiedKycsError ? <p role="alert" className="py-6 text-center text-xs text-rose-400">Could not load verified KYC users.</p>
                      : !verifiedKycs?.users.length ? <p className="py-6 text-center text-xs text-slate-500">No verified users found.</p>
                        : <div className="space-y-3">
                          {verifiedKycs.users.map((u) => (
                            <details key={u._id} className="rounded-xl border border-emerald-900/50 bg-slate-900/60">
                              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">
                                <span><span className="block text-sm font-bold text-white">{u.name}</span><span className="text-slate-400">{u.email}</span></span>
                                <span className="font-bold text-emerald-400">Verified · {formatDate(u.kycDetails?.reviewedAt)}</span>
                              </summary>
                              <div className="space-y-3 border-t border-slate-800 p-4 text-xs text-slate-300">
                                <p>Full name: {u.kycDetails?.fullName || 'Unavailable'} · Country: {countryName(u.country)}</p>
                                <p>Document: {u.kycDetails?.documentType || 'Unavailable'} · ID: {u.kycDetails?.documentNumber || 'Unavailable'}</p>
                                <p>Submitted: {formatDate(u.kycDetails?.submittedAt)} · Reviewed: {formatDate(u.kycDetails?.reviewedAt)}</p>
                                <div className="flex flex-wrap gap-3">
                                  {[['ID front', u.kycDetails?.idFrontUrl], ['ID back', u.kycDetails?.idBackUrl], ['Selfie', u.kycDetails?.selfieUrl]].map(([label, url]) => url && <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-cyan-300 underline underline-offset-2">{label}<ExternalLink className="h-3 w-3" /></a>)}
                                </div>
                              </div>
                            </details>
                          ))}
                        </div>}
                  {verifiedKycs?.pagination.pages > 1 && <div className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-400">
                    <span>Page {verifiedKycs.pagination.page} of {verifiedKycs.pagination.pages}</span>
                    <div className="flex gap-2">
                      <button type="button" disabled={verifiedKycPage <= 1} onClick={() => setVerifiedKycPage((page) => page - 1)} className="rounded-lg border border-slate-700 px-3 py-2 disabled:opacity-40">Previous</button>
                      <button type="button" disabled={verifiedKycPage >= verifiedKycs.pagination.pages} onClick={() => setVerifiedKycPage((page) => page + 1)} className="rounded-lg border border-slate-700 px-3 py-2 disabled:opacity-40">Next</button>
                    </div>
                  </div>}
                </section>
              )}
            </div>
          )}

          {/* TAB 3 & 4: COMBINED DEPOSIT & CASHOUT QUEUE */}
          {(activeTab === 'deposits' || activeTab === 'withdrawals') && (
            <div className="space-y-4">
              {/* Top Sub-tab Toggle Bar */}
              <div className="flex items-center gap-2 p-1.5 bg-slate-900/90 border border-slate-800 rounded-2xl w-fit text-xs">
                <button
                  onClick={() => setActiveTab('deposits')}
                  className={`px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition ${
                    activeTab === 'deposits'
                      ? 'bg-emerald-600 text-white shadow-lg'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <DollarSign className="w-4 h-4" />
                  <span>Pending Deposit Proofs</span>
                  {pendingDeposits?.length > 0 && (
                    <span className="bg-emerald-950 text-emerald-300 border border-emerald-700 px-2 py-0.5 rounded-full text-[10px]">
                      {pendingDeposits.length}
                    </span>
                  )}
                </button>

                <button
                  onClick={() => setActiveTab('withdrawals')}
                  className={`px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition ${
                    activeTab === 'withdrawals'
                      ? 'bg-amber-600 text-white shadow-lg'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  <span>Pending Cashout Requests</span>
                  {pendingWithdrawals?.length > 0 && (
                    <span className="bg-amber-950 text-amber-300 border border-amber-700 px-2 py-0.5 rounded-full text-[10px]">
                      {pendingWithdrawals.length}
                    </span>
                  )}
                </button>
              </div>

              {/* Sub-tab Content: Deposits */}
              {activeTab === 'deposits' && (
                <div className="neon-card p-6 rounded-2xl border border-slate-800">
                  <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                    <DollarSign className="w-5 h-5 text-emerald-400" /> Pending Deposit Proofs Queue
                  </h3>

                  {loadingDeposits ? (
                    <div className="py-12 text-center text-slate-400 flex items-center justify-center gap-2">
                      <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                      <span>Loading pending deposit submissions...</span>
                    </div>
                  ) : depositsError ? (
                    <div role="alert" className="py-12 text-center text-rose-400">Could not load deposit requests.</div>
                  ) : !pendingDeposits || pendingDeposits.length === 0 ? (
                    <div className="py-12 text-center text-slate-500 text-xs">
                      No pending deposit proofs in the queue.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {pendingDeposits.map((d) => {
                        const isProcessingThis = processingId === d._id || depositActionMutation.isPending;
                        const edit = depositEdits[d._id] || {};
                        const amountText = edit.amount ?? String(d.amount);
                        const amountValid = /^\d+(?:\.\d{1,2})?$/.test(amountText) && Number(amountText) > 0 && Number.isSafeInteger(Math.round(Number(amountText) * 100));
                        const changed = amountValid && Number(amountText) !== d.amount;
                        const reason = edit.reason || '';
                        const extraText = edit.extra ?? '';
                        const extraValid = extraText === '' || (/^\d+(?:\.\d{1,2})?$/.test(extraText) && Number.isSafeInteger(Math.round(Number(extraText) * 100)));
                        const extra = extraText === '' ? 0 : Number(extraText);
                        const total = Number(amountText) + extra;
                        const canApprove = amountValid && extraValid && Number.isSafeInteger(Math.round(total * 100)) && (!changed || (reason.trim().length >= 10 && reason.trim().length <= 300));
                        return (
                          <div key={d._id} className="p-4 bg-slate-900/60 rounded-xl border border-slate-800 text-xs space-y-3">
                            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-slate-800 pb-3">
                              <div>
                                <span className="font-bold text-white text-sm block">{d.user?.name}</span>
                                <span className="text-slate-400">{d.user?.email}</span>
                                <span className="mt-1 block text-[10px] text-slate-500">Joined {formatDate(d.user?.createdAt)}</span>
                              </div>
                              <div className="text-left sm:text-right">
                                <span className="text-emerald-400 font-bold text-sm block">${d.amount} USDT</span>
                                <span className="text-slate-400 text-[11px]">Via {d.paymentMethod || 'USDT'}</span>
                              </div>
                            </div>

                            <div className="rounded-xl border border-cyan-900/50 bg-cyan-950/20 px-4 py-3 text-slate-300">
                              <p className="font-semibold text-cyan-200">Request context</p>
                              {d.queueContext ? (
                                <p className="mt-1">Deposit request #{d.queueContext.requestNumber} · Earlier requests: {d.queueContext.earlierCompleted} completed, {d.queueContext.earlierRejected} rejected.</p>
                              ) : <p className="mt-1 text-slate-400">Request history unavailable.</p>}
                              {d.principalAtSubmission != null ? (
                                <p className="mt-1">Principal at submission: {formatUsdt(d.principalAtSubmission)}.</p>
                              ) : <p className="mt-1 text-slate-400">Principal at submission was not recorded for this request.</p>}
                              <p className="mt-1 text-[10px] text-slate-500">Account context, not a reason supplied by the user.</p>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="space-y-2">
                                <div>
                                  <span className="text-slate-400 block font-semibold">Transaction Hash / Order ID:</span>
                                  <span className="font-mono text-cyan-400 text-[11px] break-all bg-slate-950 p-2 rounded-lg border border-slate-800 block mt-1">
                                    {d.txHash}
                                  </span>
                                </div>
                                <div className="text-slate-400 text-[11px]">
                                  Submitted: {new Date(d.createdAt).toLocaleString()}
                                </div>
                              </div>

                              {/* Cloudinary Screenshot Proof */}
                              <div>
                                <span className="text-slate-400 block font-semibold mb-1">Transfer Proof Screenshot:</span>
                                {d.paymentProofUrl ? (
                                  <a
                                    href={d.paymentProofUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="relative block group"
                                  >
                                    <img
                                      src={d.paymentProofUrl}
                                      alt="Payment Proof"
                                      className="h-32 w-full object-cover rounded-lg border border-slate-700 group-hover:border-emerald-400 transition"
                                    />
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-xs font-bold gap-1 rounded-lg transition">
                                      <ExternalLink className="w-4 h-4" /> View Full Proof
                                    </div>
                                  </a>
                                ) : (
                                  <div className="h-32 w-full rounded-lg border border-slate-800 bg-slate-950 flex items-center justify-center text-slate-500 text-[11px]">
                                    No screenshot proof uploaded
                                  </div>
                                )}
                              </div>
                            </div>

                            {d.reviewCapabilities?.correctAmount && (
                              <div className="rounded-xl border border-amber-900/50 bg-amber-950/10 p-4">
                                <label htmlFor={`deposit-amount-${d._id}`} className="block font-semibold text-amber-200">Verified amount to credit (USDT)</label>
                                <p className="mt-1 text-slate-400">Check the transfer proof before changing this amount. Submitted: {formatUsdt(d.amount)}.</p>
                                <input
                                  id={`deposit-amount-${d._id}`}
                                  type="number" min="0.01" step="0.01" value={amountText}
                                  onChange={(event) => setDepositEdits((current) => ({ ...current, [d._id]: { ...current[d._id], amount: event.target.value } }))}
                                  className="mt-2 w-full max-w-xs rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                                />
                                {!amountValid && <p role="alert" className="mt-1 text-rose-300">Enter a positive amount with at most two decimal places.</p>}
                                {changed && (
                                  <div className="mt-3">
                                    <label htmlFor={`deposit-reason-${d._id}`} className="block font-semibold text-slate-300">Correction reason (10–300 characters)</label>
                                    <textarea
                                      id={`deposit-reason-${d._id}`} maxLength={300} value={reason}
                                      onChange={(event) => setDepositEdits((current) => ({ ...current, [d._id]: { ...current[d._id], reason: event.target.value } }))}
                                      className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                                      placeholder="Explain what the transfer proof shows"
                                    />
                                    {Number(amountText) < Number(d.minimumRequiredAtSubmission) && <p className="mt-1 text-amber-300">The verified amount is below the submission minimum; crediting it does not guarantee the plan's profit threshold is met.</p>}
                                  </div>
                                )}
                              </div>
                            )}

                            {d.reviewCapabilities?.extraCredit && (
                              <div className="rounded-xl border border-cyan-900/50 bg-cyan-950/10 p-4">
                                <label htmlFor={`deposit-extra-${d._id}`} className="block font-semibold text-cyan-200">Extra investment credit (USDT, optional)</label>
                                <p className="mt-1 text-slate-400">Added to investment balance separately from the verified deposit. The user will be notified.</p>
                                <input
                                  id={`deposit-extra-${d._id}`} type="number" min="0" step="0.01" value={extraText}
                                  onChange={(event) => setDepositEdits((current) => ({ ...current, [d._id]: { ...current[d._id], extra: event.target.value } }))}
                                  className="mt-2 w-full max-w-xs rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                                  placeholder="0.00"
                                />
                                {!extraValid && <p role="alert" className="mt-1 text-rose-300">Enter a non-negative amount with at most two decimal places.</p>}
                              </div>
                            )}

                            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                              <button
                                disabled={isProcessingThis}
                                onClick={() => depositActionMutation.mutate({ id: d._id, action: 'REJECT' })}
                                className="px-4 py-2 rounded-xl bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-300 font-bold flex items-center gap-1.5 transition text-xs disabled:opacity-40"
                              >
                                <X className="w-4 h-4" /> Reject Deposit
                              </button>

                              <button
                                disabled={isProcessingThis || !canApprove}
                                onClick={() => {
                                  const verified = Number(amountText);
                                  if (!window.confirm(`Approve this deposit? Submitted: ${formatUsdt(d.amount)}. Verified deposit: ${formatUsdt(verified)}. Extra credit: ${formatUsdt(extra)}. Total investment credit: ${formatUsdt(total)}.`)) return;
                                  depositActionMutation.mutate({ id: d._id, action: 'APPROVE', ...(changed ? { correctedAmount: amountText, correctionReason: reason } : {}), ...(extra > 0 ? { extraCredit: extraText } : {}) });
                                }}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 transition text-xs disabled:opacity-40 shadow-lg shadow-emerald-950/50"
                              >
                                <Check className="w-4 h-4" /> Approve & Credit {canApprove ? formatUsdt(total) : '—'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Sub-tab Content: Cashouts */}
              {activeTab === 'withdrawals' && (
                <div className="neon-card p-6 rounded-2xl border border-slate-800">
                  <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                    <Clock className="w-5 h-5 text-amber-400" /> Pending Cashout Requests Queue
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-3 px-3">Investor Email</th>
                          <th className="py-3 px-3">Gross Requested</th>
                          <th className="py-3 px-3">Net Payout (20% Fee)</th>
                          <th className="py-3 px-3">Withdrawal Destination</th>
                          <th className="py-3 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {loadingWithdrawals ? (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-slate-500">Loading pending requests...</td>
                          </tr>
                        ) : withdrawalsError ? (
                          <tr><td colSpan={5} role="alert" className="py-4 text-center text-rose-400">Could not load withdrawal requests.</td></tr>
                        ) : pendingWithdrawals?.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-slate-500">No pending withdrawal requests.</td>
                          </tr>
                        ) : (
                          pendingWithdrawals?.map((w) => {
                            const isProcessingThis = processingId === w._id || withdrawalActionMutation.isPending;
                            const legacyDestination = w.description?.match(/Cashout request to (.+?) \(Net Payout:/)?.[1];
                            return (
                              <tr key={w._id}>
                                <td className="py-3 px-3 font-semibold text-white">
                                  {w.user?.email}
                                  <div className="mt-1 font-normal text-[10px] text-slate-500">Joined {formatDate(w.user?.createdAt)}</div>
                                  {w.queueContext && <div className="mt-1 font-normal text-[10px] text-slate-400">Request #{w.queueContext.requestNumber} · Earlier: {w.queueContext.earlierCompleted} completed, {w.queueContext.earlierRejected} rejected</div>}
                                </td>
                                <td className="py-3 px-3 font-bold text-slate-300">${w.amount} USDT</td>
                                <td className="py-3 px-3 font-bold text-emerald-400">${w.netAmount} USDT</td>
                                <td className="py-3 px-3 font-mono text-cyan-400 break-all">{w.receiverAddress || legacyDestination || 'Address unavailable'}</td>
                                <td className="py-3 px-3 text-right space-x-2">
                                  <button
                                    disabled={isProcessingThis}
                                    onClick={() => withdrawalActionMutation.mutate({ id: w._id, action: 'APPROVE' })}
                                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg font-bold transition inline-flex items-center gap-1"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>{isProcessingThis ? 'Processing...' : `Pay Net $${w.netAmount}`}</span>
                                  </button>
                                  <button
                                    disabled={isProcessingThis}
                                    onClick={() => withdrawalActionMutation.mutate({ id: w._id, action: 'REJECT' })}
                                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg font-bold transition inline-flex items-center gap-1"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    <span>{isProcessingThis ? 'Processing...' : 'Reject'}</span>
                                  </button>
                                  <button type="button" disabled={isProcessingThis || !w.user} onClick={() => setIssueTarget({ withdrawalId: w._id, name: w.user.name, email: w.user.email })} className="mt-2 px-3 py-1.5 bg-amber-800 hover:bg-amber-700 disabled:opacity-40 text-white rounded-lg font-bold inline-flex items-center gap-1">
                                    <AlertCircle className="w-3.5 h-3.5" /> Withdrawal issue
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: USER DIRECTORY */}
          {activeTab === 'users' && (
            <div className="neon-card p-6 rounded-2xl border border-slate-800">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-cyan-400" /> User Financial Overview
                </h3>

                <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                  <div className="relative w-full sm:w-60">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search name or email..."
                      value={userSearchQuery}
                      onChange={(e) => { setUserSearchQuery(e.target.value); setUserPage(1); }}
                      aria-label="Search users by name or email"
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                    />
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto w-full sm:w-auto">
                    <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    {[
                      { label: 'All Users', key: 'ALL' },
                      { label: 'Qualified', key: 'ACTIVE_QUALIFIED' },
                      { label: 'Below plan minimum', key: 'BELOW_THRESHOLD' },
                      { label: '$0 Balance', key: 'UNINVESTED' },
                    ].map((st) => (
                      <button
                        key={st.key}
                        onClick={() => { setUserStatusFilter(st.key); setUserPage(1); }}
                        aria-pressed={userStatusFilter === st.key}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0 transition ${
                          userStatusFilter === st.key
                            ? 'bg-purple-600 text-white shadow-md'
                            : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {userCountryFilter && (
                <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-cyan-800/60 bg-cyan-950/20 px-4 py-3 text-xs">
                  <span className="text-slate-300">Registered country: <strong className="text-cyan-300">{countryName(userCountryFilter === 'UNKNOWN' ? null : userCountryFilter)}</strong></span>
                  <button type="button" onClick={() => { setUserCountryFilter(''); setUserPage(1); }} className="font-semibold text-cyan-300 underline underline-offset-2 hover:text-white">Show all countries</button>
                </div>
              )}
              <p className="mb-4 text-xs leading-relaxed text-slate-400">
                Amounts are completed totals; counts distinguish completed, pending and rejected requests. Wallet total is principal + profit + referral after pending reservations. Requestable gross is an estimate before the 20% fee. Withdrawal targets depend on plan. Email verification for new accounts, approved KYC and a valid TRC20 address remain required. Shortfall uses current principal, not lifetime deposits.
              </p>
              <p className="mb-2 text-xs text-slate-500 sm:hidden">Swipe horizontally to see all financial columns.</p>
              <div className="overflow-x-auto" role="region" aria-label="User financial overview table" tabIndex={0}>
                <table className="w-full min-w-[1660px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-3 px-3">Name & Email</th>
                      <th className="py-3 px-3">Country</th>
                      <th className="py-3 px-3">Completed deposits</th>
                      <th className="py-3 px-3">Completed withdrawals</th>
                      <th className="py-3 px-3">Current principal</th>
                      <th className="py-3 px-3">Wallet balance</th>
                      <th className="py-3 px-3">Requestable gross</th>
                      <th className="py-3 px-3">Earnings credited today · UTC</th>
                      <th className="py-3 px-3">Eligible earnings · excl. investment</th>
                      <th className="py-3 px-3">Referral earned</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3 text-right">Shortfall to plan minimum</th>
                      <th className="py-3 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {loadingUserOverview ? (
                      <tr>
                        <td colSpan={13} className="py-4 text-center text-slate-500">
                          Loading user directory...
                        </td>
                      </tr>
                    ) : userOverviewError ? (
                      <tr><td colSpan={13} role="alert" className="py-4 text-center text-rose-400">Could not load user financial overview.</td></tr>
                    ) : overviewUsers.length === 0 ? (
                      <tr>
                        <td colSpan={13} className="py-4 text-center text-slate-500">
                          No users matched your search or filter criteria.
                        </td>
                      </tr>
                    ) : (
                      overviewUsers.map((u) => (
                        <tr key={u.userId} className="hover:bg-slate-900/40">
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5 font-bold text-white">
                              <span>{u.name}</span>
                              <span
                                role="img"
                                aria-label={u.emailVerified ? 'Email verified' : 'Email not verified'}
                                title={u.emailVerified ? 'Email verified' : 'Email not verified'}
                                className={`h-2.5 w-2.5 rounded-full border ${u.emailVerified ? 'border-amber-300 bg-amber-400' : 'border-rose-300 bg-rose-500'}`}
                              />
                              {u.isKycVerified === true && (
                                <span role="img" aria-label="KYC verified" title="KYC verified">
                                  <CheckCircle className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                                </span>
                              )}
                              {u.hasCompletedDeposit === true && (
                                <span role="img" aria-label="Completed deposit recorded" title="Completed deposit recorded" className="inline-flex items-center text-cyan-300">
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  <Check className="-ml-2 h-3.5 w-3.5" aria-hidden="true" />
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">{u.email}</div>
                            <div className="mt-1 text-[10px] text-slate-500">Joined {formatDate(u.joinedAt)}</div>
                          </td>
                          <td className="py-3 px-3 text-slate-300">{countryName(u.country)}</td>
                          <td className="py-3 px-3 text-cyan-300">{formatUsdt(u.totalDeposited)}<div className="mt-1 text-[10px] text-slate-500">{formatCounts(u.depositCounts)}</div></td>
                          <td className="py-3 px-3 text-rose-300">{formatUsdt(u.totalWithdrawn)}<div className="mt-1 text-[10px] text-slate-500">{formatCounts(u.withdrawalCounts)}</div></td>
                          <td className="py-3 px-3 font-bold text-cyan-400">{formatUsdt(u.mainBalance)}</td>
                          <td className="py-3 px-3 font-bold text-slate-200">{formatUsdt(u.walletTotal)}</td>
                          <td className="py-3 px-3 font-bold text-emerald-400">
                            {formatUsdt(u.requestableGross)}
                            <div className="mt-1 text-[10px] font-normal text-slate-400">{withdrawalEligibilityLabel[u.withdrawalEligibility] || 'Unknown'}</div>
                          </td>
                          <td className="py-3 px-3 font-bold text-emerald-300">{formatUsdt(u.todayEarningsCredited)}</td>
                          <td className="py-3 px-3 font-bold text-amber-300">
                            {formatUsdt(u.withdrawableEarningsGross)}
                            <div className="mt-1 text-[10px] font-normal text-slate-400">Eligible profit + referral only</div>
                          </td>
                          <td className="py-3 px-3 text-amber-300">{formatUsdt(u.totalReferralEarned)}</td>
                          <td className="py-3 px-3">
                            {u.status === 'ACTIVE_QUALIFIED' && (
                              <span className="bg-emerald-950 text-emerald-400 border border-emerald-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                Meets plan minimum
                              </span>
                            )}
                            {u.status === 'BELOW_THRESHOLD' && (
                              <span className="bg-amber-950 text-amber-400 border border-amber-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                Below Threshold
                              </span>
                            )}
                            {u.status === 'UNINVESTED' && (
                              <span className="bg-rose-950 text-rose-400 border border-rose-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                Uninvested ($0)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-slate-300">
                            {u.remainingToMinThreshold > 0 ? (
                              <span className="text-amber-400">Needs ${u.remainingToMinThreshold.toFixed(2)} USDT</span>
                            ) : (
                              <span className="text-emerald-400">Threshold Met</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <ProfitUserButton user={u} />
                            <button
                              type="button"
                              onClick={() => { setSelectedLedgerUserId(u.userId); setLedgerPage(1); setLedgerType(''); setClockNow(Date.now()); setActiveTab('ledger'); }}
                              className="mb-2 inline-flex items-center gap-1.5 rounded-lg border border-cyan-800 px-2.5 py-1.5 text-cyan-300 hover:bg-cyan-950/60"
                            >
                              View history
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeductionUser(u);
                                setDeductionAmount('');
                                setDeductionReason('');
                                setDeductionEmail('');
                                setDeductionAttempt(null);
                              }}
                              className="mb-2 ml-1 inline-flex items-center gap-1.5 rounded-lg border border-amber-700 px-2.5 py-1.5 text-amber-300 hover:bg-amber-950/60"
                              aria-label={`Deduct investment from ${u.email}`}
                            >
                              Deduct investment
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDeleteUser(u);
                                setDeleteConfirmationEmail('');
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-900/70 bg-rose-950/40 text-rose-300 hover:bg-rose-900/70 transition"
                              aria-label={`Permanently delete ${u.email}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {userOverview && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
                  <span>{userOverview.pagination.total} matching users · Page {userOverview.pagination.page} of {Math.max(1, userOverview.pagination.pages)}</span>
                  <div className="flex gap-2">
                    <button type="button" disabled={userPage <= 1} onClick={() => setUserPage((page) => page - 1)} className="rounded-lg border border-slate-700 px-3 py-2 hover:bg-slate-800 disabled:opacity-40">Previous</button>
                    <button type="button" disabled={userPage >= userOverview.pagination.pages} onClick={() => setUserPage((page) => page + 1)} className="rounded-lg border border-slate-700 px-3 py-2 hover:bg-slate-800 disabled:opacity-40">Next</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'announcements' && (
            <section className="neon-card p-6 rounded-2xl border border-slate-800 max-w-3xl">
              <h3 className="text-base font-bold text-white mb-2 flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-amber-400" /> Send a website update
              </h3>
              <p className="text-xs text-slate-400 mb-5">
                Choose which registered accounts receive an inbox notification and email. Optional mobile push also requires an enabled device.
              </p>
              <div className="mb-6 rounded-xl border border-amber-800/60 bg-amber-950/20 p-4">
                <h4 className="text-sm font-bold text-white">Withdrawal technical issue</h4>
                <p className="mt-1 text-xs text-slate-300">Preview a personalized email and notification for KYC-approved users only.</p>
                <button type="button" onClick={() => setIssueTarget({})} className="mt-3 rounded-lg bg-amber-700 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600">Preview withdrawal issue notice</button>
                <h5 className="mt-4 text-xs font-bold text-slate-200">Recent withdrawal notices</h5>
                {issueHistoryError ? <p role="alert" className="mt-2 text-xs text-rose-300">Could not load notice history. <button type="button" onClick={() => retryIssueHistory()} className="underline">Retry</button></p> : !issueHistory ? <p className="mt-2 text-xs text-slate-400">Loading...</p> : issueHistory.length === 0 ? <p className="mt-2 text-xs text-slate-400">No notices yet.</p> : (
                  <ul className="mt-2 space-y-2 text-xs text-slate-300">{issueHistory.map((notice) => (
                    <li key={notice.id}>{new Date(notice.createdAt).toLocaleString()} · {notice.scope === 'verified' ? 'KYC-approved users' : `Request ${notice.withdrawal}`} · {notice.done + notice.skipped + notice.unknown}/{notice.total} processed · {notice.notifications} notifications · {notice.done - notice.notifications} notifications not confirmed · {notice.emailsAccepted} emails accepted · {notice.done - notice.emailsAccepted} emails not confirmed · {notice.skipped} skipped · {notice.unknown} unknown</li>
                  ))}</ul>
                )}
                <p className="mt-2 text-xs text-slate-400">SMTP acceptance is not inbox delivery. Review unconfirmed and unknown outcomes before resending.</p>
              </div>
              <div className="space-y-4">
                <div>
                  <label htmlFor="announcement-title" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Notification title
                  </label>
                  <input
                    id="announcement-title"
                    value={announcementTitle}
                    onChange={(event) => setAnnouncementTitle(event.target.value)}
                    minLength={3}
                    maxLength={100}
                    required
                    placeholder="For example: New account feature"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="announcement-message" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Message
                  </label>
                  <textarea
                    id="announcement-message"
                    value={announcementMessage}
                    onChange={(event) => setAnnouncementMessage(event.target.value)}
                    minLength={5}
                    maxLength={300}
                    rows={4}
                    required
                    placeholder="Write a clear, professional update for your users."
                    className="w-full resize-y bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                  <p className="text-right text-[10px] text-slate-500 mt-1">{announcementMessage.length}/300</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={announcementTitle.trim().length < 3 || announcementMessage.trim().length < 5}
                    onClick={() => setAnnouncementPreviewAudience('all')}
                    className="rounded-xl bg-cyan-700 px-4 py-3 text-xs font-bold text-white transition hover:bg-cyan-600 disabled:opacity-50"
                  >
                    Preview · all registered users
                  </button>
                  <button
                    type="button"
                    disabled={announcementTitle.trim().length < 3 || announcementMessage.trim().length < 5}
                    onClick={() => setAnnouncementPreviewAudience('kyc_approved')}
                    className="rounded-xl bg-emerald-700 px-4 py-3 text-xs font-bold text-white transition hover:bg-emerald-600 disabled:opacity-50"
                  >
                    Preview · KYC-approved users
                  </button>
                </div>
              </div>
              <div className="mt-6 border-t border-slate-800 pt-4">
                <h4 className="text-xs font-bold text-slate-200">Recent announcements</h4>
                {announcementHistoryError ? <p role="alert" className="mt-2 text-xs text-rose-300">Could not load announcement history. <button type="button" onClick={() => retryAnnouncementHistory()} className="underline">Retry</button></p> : !announcementHistory ? <p className="mt-2 text-xs text-slate-400">Loading...</p> : announcementHistory.length === 0 ? <p className="mt-2 text-xs text-slate-400">No announcements sent yet.</p> : (
                  <ul className="mt-2 space-y-3 text-xs text-slate-300">{announcementHistory.map((dispatch) => (
                    <li key={dispatch.id} className="rounded-lg border border-slate-800 p-3">
                      <p className="font-semibold text-white">{dispatch.title}</p>
                      <p className="mt-1 text-slate-400">{new Date(dispatch.createdAt).toLocaleString()} · {dispatch.audience === 'all' ? 'All registered users' : 'KYC-approved users'} · {dispatch.done + dispatch.skipped + dispatch.unknown}/{dispatch.total} processed</p>
                      <p className="mt-1">Notifications: {dispatch.notifications} · Emails accepted: {dispatch.emailsAccepted} · Notifications not confirmed: {dispatch.done - dispatch.notifications} · Emails not confirmed: {dispatch.done - dispatch.emailsAccepted} · Skipped: {dispatch.skipped} · Unknown: {dispatch.unknown}</p>
                    </li>
                  ))}</ul>
                )}
                <p className="mt-2 text-[10px] text-slate-500">SMTP acceptance does not guarantee inbox delivery. Review unconfirmed and unknown outcomes before retrying.</p>
              </div>
            </section>
          )}

          {/* TAB 6: ADMIN PROFILE SETTINGS */}
          {activeTab === 'profile' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="neon-card p-6 rounded-2xl border border-slate-800">
                <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                  <User className="w-5 h-5 text-purple-400" /> Admin Credentials
                </h3>

                <form onSubmit={handleUpdateAdminProfile} className="space-y-4 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1 font-semibold">Administrator Name</label>
                    <input
                      type="text"
                      value={adminName}
                      onChange={(e) => setAdminName(e.target.value)}
                      required
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1 font-semibold">Email Address</label>
                    <input
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      required
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1 font-semibold">Security Level</label>
                    <div className="inline-block bg-purple-950 text-purple-300 border border-purple-800 px-3 py-1 rounded-full text-[11px] font-bold">
                      Super Admin Privileges
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingAdminProfile}
                    className="w-full py-2.5 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl transition flex items-center justify-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingAdminProfile ? 'Saving...' : 'Save Profile'}</span>
                  </button>
                </form>
              </div>

              <div className="neon-card p-6 rounded-2xl border border-slate-800">
                <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                  <Key className="w-5 h-5 text-amber-400" /> Security & Password
                </h3>

                <form onSubmit={handleChangeAdminPassword} className="space-y-4 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1 font-semibold">Current Password</label>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      placeholder="Enter current password"
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1 font-semibold">New Password</label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={PASSWORD_MIN_LENGTH}
                      pattern={PASSWORD_PATTERN.source}
                      title={PASSWORD_REQUIREMENTS}
                      placeholder="Enter a strong password"
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{PASSWORD_REQUIREMENTS}</span>
                  </div>

                  <button
                    type="submit"
                    disabled={changingPassword}
                    className="w-full py-2.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-bold transition flex items-center justify-center gap-2"
                  >
                    <Key className="w-4 h-4" />
                    <span>{changingPassword ? 'Updating...' : 'Update Password'}</span>
                  </button>
                </form>
              </div>

              <div className="neon-card p-6 rounded-2xl border border-cyan-500/30 lg:col-span-2">
                <h3 className="text-base font-bold text-white mb-2 flex items-center gap-2">
                  <Users className="w-5 h-5 text-cyan-400" /> Admin Referral Code
                </h3>
                <p className="text-xs text-slate-400 mb-4">
                  Share this code with people who register. It is for referral tracking only; no bonus or reward is paid for admin referrals.
                </p>
                {loadingAdminReferralCode ? (
                  <p className="text-sm text-slate-400">Generating your admin referral code...</p>
                ) : adminReferralCodeError ? (
                  <p className="text-sm text-rose-400">Could not load the admin referral code. Please refresh and try again.</p>
                ) : (
                  <div className="flex items-center gap-3">
                    <code className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-lg font-bold tracking-widest text-cyan-300">
                      {adminReferralCode}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyAdminReferralCode}
                      className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-cyan-500"
                    >
                      <Copy className="h-4 w-4" />
                      Copy Code
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* KYC Rejection Reason Modal */}
      {issueTarget && <WithdrawalIssueDialog target={issueTarget} onClose={() => setIssueTarget(null)} />}
      {announcementPreviewAudience && (
        <AnnouncementPreviewDialog
          key={`${announcementPreviewAudience}:${announcementTitle}:${announcementMessage}`}
          audience={announcementPreviewAudience}
          title={announcementTitle.trim()}
          message={announcementMessage.trim()}
          onClose={() => setAnnouncementPreviewAudience('')}
        />
      )}
      {deductionUser && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4">
          <form onSubmit={submitDeduction} role="dialog" aria-modal="true" aria-labelledby="deduction-title" className="w-full max-w-lg space-y-4 rounded-2xl border border-amber-800/70 bg-[#0a101d] p-6">
            <h4 id="deduction-title" className="flex items-center gap-2 text-base font-bold text-white">
              <AlertCircle className="h-5 w-5 text-amber-400" /> Deduct investment
            </h4>
            <p className="break-all text-sm font-semibold text-amber-300">{deductionUser.name} · {deductionUser.email}</p>
            <p className="text-xs leading-relaxed text-slate-300">
              Displayed investment: {formatUsdt(deductionUser.mainBalance)}. Profit and referral balances will not be deducted. Below the plan minimum, profit pauses. The current balance is checked again on submission. The reason is recorded and visible in transaction data.
            </p>
            {deductionAttempt && <p role="alert" className="text-xs text-amber-300">Result is unknown. Retry the same request; before closing or refreshing, check transaction history to avoid a duplicate deduction.</p>}
            <label className="block text-xs text-slate-400" htmlFor="deduction-amount">Amount in USDT</label>
            <input id="deduction-amount" type="number" min="0.01" step="0.01" required disabled={Boolean(deductionAttempt)} value={deductionAmount} onChange={(event) => setDeductionAmount(event.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white disabled:opacity-60" />
            <label className="block text-xs text-slate-400" htmlFor="deduction-reason">Reason (10–300 characters)</label>
            <textarea id="deduction-reason" minLength={10} maxLength={300} required disabled={Boolean(deductionAttempt)} value={deductionReason} onChange={(event) => setDeductionReason(event.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white disabled:opacity-60" />
            <label className="block text-xs text-slate-400" htmlFor="deduction-email">Type the user's email to confirm</label>
            <input id="deduction-email" type="email" required autoComplete="off" disabled={Boolean(deductionAttempt)} value={deductionEmail} onChange={(event) => setDeductionEmail(event.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white disabled:opacity-60" />
            <div className="flex justify-end gap-3">
              <button type="button" disabled={deductionMutation.isPending} onClick={() => {
                if (deductionAttempt && !window.confirm('The result is unknown. Check transaction history before starting another deduction. Close anyway?')) return;
                setDeductionUser(null);
                setDeductionAttempt(null);
              }} className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={deductionMutation.isPending || deductionEmail.trim().toLowerCase() !== deductionUser.email.toLowerCase()} className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-500 disabled:opacity-50">
                {deductionMutation.isPending ? 'Processing...' : deductionAttempt ? 'Retry same request' : 'Confirm deduction'}
              </button>
            </div>
          </form>
        </div>
      )}
      {rejectModalOpen && selectedKycUser && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0a101d] border border-rose-900/60 rounded-2xl p-6 max-w-md w-full space-y-4">
            <h4 className="text-base font-bold text-white flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-400" /> Reject KYC for {selectedKycUser.name}
            </h4>
            <p className="text-xs text-slate-400">
              State the rejection reason so the client can submit acceptable replacement documents.
            </p>

            <textarea
              rows={3}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="e.g. ID Front photo is blurry or illegible."
              className="w-full bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
            />

            <div className="flex justify-end gap-3">
              <button
                onClick={() => setRejectModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-slate-400 hover:text-white text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={() =>
                  kycReviewMutation.mutate({
                    userId: selectedKycUser._id,
                    action: 'REJECT',
                    reason: rejectionReason,
                  })
                }
                disabled={kycReviewMutation.isLoading}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedDeleteUser && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0a101d] border border-rose-900/70 rounded-2xl p-6 max-w-lg w-full space-y-4">
            <h4 className="text-base font-bold text-white flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-400" /> Permanently delete account?
            </h4>
            <p className="text-sm font-semibold text-rose-300 break-all">{selectedDeleteUser.email}</p>
            <p className="text-xs text-slate-300">
              This irreversible action removes the user, wallet and balances, transaction history, referral records, KYC details, and stored KYC/deposit-proof images. It cannot be undone.
            </p>
            <label className="block text-xs text-slate-400" htmlFor="delete-user-confirmation">
              Type the email address above to confirm:
            </label>
            <input
              id="delete-user-confirmation"
              type="email"
              autoComplete="off"
              value={deleteConfirmationEmail}
              onChange={(event) => setDeleteConfirmationEmail(event.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:border-rose-500 focus:outline-none"
            />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedDeleteUser(null);
                  setDeleteConfirmationEmail('');
                }}
                disabled={deleteUserMutation.isPending}
                className="px-4 py-2 rounded-xl bg-slate-900 text-slate-300 hover:text-white text-xs font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  deleteUserMutation.mutate({
                    userId: selectedDeleteUser.userId,
                    confirmEmail: deleteConfirmationEmail,
                  })
                }
                disabled={
                  deleteUserMutation.isPending ||
                  deleteConfirmationEmail.trim().toLowerCase() !== selectedDeleteUser.email.toLowerCase()
                }
                className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 text-white font-bold text-xs disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {deleteUserMutation.isPending ? 'Deleting...' : 'Permanently Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast message={toastMsg} />
    </div>
  );
};

export default AdminDashboard;