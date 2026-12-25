// src/components/modals/WithdrawModal.jsx
import { useState } from 'react';
import { X, ArrowRight, ShieldAlert, AlertTriangle, Lock } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axiosInstance from '../../api/axiosInstance';
import { EmailVerificationGate } from '../common/EmailVerification';

const WithdrawModal = ({ isOpen, onClose, onShowToast }) => {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [receiverAccount, setReceiverAccount] = useState('');
  const [error, setError] = useState('');

  // 1. Fetch live withdrawal eligibility & grace period status
  const { data: withdrawInfo, isLoading } = useQuery({
    queryKey: ['withdrawInfo'],
    queryFn: async () => {
      const res = await axiosInstance.get('/wallet/withdraw-info');
      return res.data.data;
    },
    enabled: isOpen,
  });

  // 2. Fetch KYC status
  const { data: kycData, isLoading: loadingKyc, isError: kycError, isFetching: fetchingKyc, refetch: refetchKyc } = useQuery({
    queryKey: ['kyc-status-withdraw-modal'],
    queryFn: async () => {
      const res = await axiosInstance.get('/kyc/me');
      return res.data.data;
    },
    enabled: isOpen,
  });

  const isKycApproved = kycData?.kycStatus === 'APPROVED';

  // Cashout Mutation
  const withdrawMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await axiosInstance.post('/withdrawals/request', payload);
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['wallet'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawInfo'] });
      onShowToast(data.message || 'Withdrawal request dispatched to admin payout queue!');
      handleClose();
    },
    onError: (err) => {
      setError(err.response?.data?.error || 'Failed to submit withdrawal request.');
    },
  });

  const handleClose = () => {
    setAmount('');
    setReceiverAccount('');
    setError('');
    onClose();
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');

    if (!isKycApproved) {
      setError('KYC Verification is required before requesting withdrawals.');
      return;
    }

    const requestedAmount = parseFloat(amount);
    const minimumWithdrawalAmount = withdrawInfo?.withdrawalRules?.minimumWithdrawalAmount;
    if (!Number.isFinite(minimumWithdrawalAmount)) {
      setError('Withdrawal minimum is unavailable. Please refresh and try again.');
      return;
    }
    if (!Number.isFinite(requestedAmount) || requestedAmount < minimumWithdrawalAmount) {
      setError(`Minimum withdrawal request is $${minimumWithdrawalAmount} USDT before fees.`);
      return;
    }
    const totalAvailable =
      (withdrawInfo?.mainBalance || 0) +
      (withdrawInfo?.profitBalance || 0) +
      (withdrawInfo?.referralBalance || 0);

    if (requestedAmount > totalAvailable) {
      setError(`Insufficient available balance. Total available: $${totalAvailable.toFixed(2)} USDT.`);
      return;
    }

    if (!receiverAccount.trim()) {
      setError('Please provide your receiving account details.');
      return;
    }
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(receiverAccount.trim())) {
      setError('Please enter a valid USDT TRC20 wallet address.');
      return;
    }

    withdrawMutation.mutate({
      amount: requestedAmount,
      payoutMethod: 'TRC20',
      receiverAccount: receiverAccount.trim(),
    });
  };

  if (!isOpen) return null;

  const rules = withdrawInfo?.withdrawalRules;
  const totalAvailable =
    (withdrawInfo?.mainBalance || 0) +
    (withdrawInfo?.profitBalance || 0) +
    (withdrawInfo?.referralBalance || 0);

  // Dynamic fee calculation (20% platform fee preview)
  const requestedVal = parseFloat(amount) || 0;
  const platformFee = requestedVal * 0.2; // 20%
  const netPayout = requestedVal - platformFee;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="neon-card bg-[#0b1322] max-w-md w-full max-h-[90vh] overflow-y-auto p-6 rounded-2xl relative border border-cyan-500/40 shadow-2xl">
        <button onClick={handleClose} className="absolute top-4 right-4 text-slate-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-cyan-950 border border-cyan-800 flex items-center justify-center text-cyan-400">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Withdraw Funds</h3>
            <p className="text-xs text-slate-400">Withdraw USDT to your TRON (TRC20) wallet only.</p>
          </div>
        </div>

        <EmailVerificationGate>
        {/* Error Alert */}
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-300 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {withdrawInfo && withdrawInfo.minimumInvestment != null && withdrawInfo.mainBalance < withdrawInfo.minimumInvestment && (
          <div role="status" className="mb-4 p-3 bg-amber-950/40 border border-amber-800/60 rounded-xl text-xs text-amber-200">
            Profit is paused because your principal is below ${withdrawInfo.minimumInvestment}. Add ${(withdrawInfo.minimumInvestment - withdrawInfo.mainBalance).toFixed(2)} USDT to restore the minimum and restart the 24-hour activation. Withdrawals remain subject to eligibility and the minimum request amount.
          </div>
        )}
        {loadingKyc || (fetchingKyc && (kycError || !kycData?.kycStatus)) ? (
          <div role="status" className="p-6 text-center text-xs text-slate-400">Loading verification status...</div>
        ) : kycError || !kycData?.kycStatus ? (
          <div role="alert" className="p-4 bg-rose-950/40 border border-rose-800/60 rounded-xl text-center space-y-3">
            <p className="text-xs text-slate-300">Could not load your verification status. Please try again.</p>
            <button type="button" onClick={() => refetchKyc()} className="btn-neon-outline px-4 py-2 rounded-xl text-xs font-bold">
              Retry
            </button>
          </div>
        ) : !isKycApproved ? (
          <div className="p-4 bg-rose-950/40 border border-rose-800/60 rounded-xl text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
            <h4 className="text-sm font-bold text-white">KYC Verification Required</h4>
            <p className="text-xs text-slate-300 leading-relaxed">
              Only verified accounts can request withdrawals. Please visit the Verification page to upload your documents.
            </p>
          </div>
        ) : isLoading ? (
          <div className="p-6 text-center text-xs text-slate-400">Loading withdrawal rules...</div>
        ) : !Number.isFinite(rules?.minimumWithdrawalAmount) ? (
          <div role="alert" className="p-4 bg-rose-950/40 border border-rose-800/60 rounded-xl text-center text-xs text-slate-300">
            Withdrawal rules are unavailable. Please close and reopen this form to try again.
          </div>
        ) : !rules?.canWithdraw ? (
          /* Locked Status View */
          <div className="p-4 bg-amber-950/40 border border-amber-800/60 rounded-xl text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
            <h4 className="text-sm font-bold text-white">Withdrawal Locked</h4>
            <p className="text-xs text-slate-300 leading-relaxed">
              Your initial withdrawal period is no longer available. Accumulate at least{' '}
              <strong className="text-amber-300">${Number(rules?.profitLockTarget || 0).toFixed(2)} USDT</strong>{' '}
              {withdrawInfo?.investmentPlan === 'MICRO'
                ? 'in investment profit. Referral bonuses do not count toward this target. Once reached, the target remains unlocked.'
                : 'in unwithdrawn profit and referral credits. Once an eligible withdrawal of at least $50 is approved, this target will not apply again.'}
            </p>
            <div className="p-2 bg-slate-900 rounded-lg text-xs font-mono text-cyan-400 border border-slate-800">
              Current Unwithdrawn Profit: ${withdrawInfo?.unwithdrawnProfitCounter?.toFixed(2) || '0.00'} USDT
            </div>
          </div>
        ) : (
          /* Active Withdrawal Form */
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 text-xs flex justify-between items-center">
              <span className="text-slate-400">Total Available Balance:</span>
              <span className="font-extrabold text-cyan-300 text-sm">${totalAvailable.toFixed(2)} USDT</span>
            </div>
            {totalAvailable < rules.minimumWithdrawalAmount && (
              <p role="status" className="text-xs text-amber-300">
                Your available balance must reach ${rules.minimumWithdrawalAmount} USDT before you can request a withdrawal.
              </p>
            )}

            <div>
              <label htmlFor="withdraw-amount" className="block text-xs font-medium text-slate-400 mb-1">Withdrawal Amount (USDT)</label>
              <p className="mb-1 text-xs text-slate-400">Minimum request: ${rules.minimumWithdrawalAmount} USDT before the 20% fee.</p>
              <input
                id="withdraw-amount"
                type="number"
                min={rules.minimumWithdrawalAmount}
                step="0.01"
                max={totalAvailable}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 100"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="withdraw-address" className="block text-xs font-medium text-slate-400 mb-1">
                Your USDT TRC20 Wallet Address
              </label>
              <input
                id="withdraw-address"
                type="text"
                required
                pattern="T[1-9A-HJ-NP-Za-km-z]{33}"
                title="Enter a valid TRON (TRC20) wallet address."
                value={receiverAccount}
                onChange={(e) => setReceiverAccount(e.target.value)}
                placeholder="Enter your TRC20 address"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none font-mono"
              />
            </div>

            {/* 20% Platform Fee Live Breakdown Box */}
            {requestedVal > 0 && (
              <div className="p-3 bg-slate-900/90 rounded-xl border border-slate-800 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Requested Amount:</span>
                  <span className="text-white">${requestedVal.toFixed(2)} USDT</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Platform Deduction (20%):</span>
                  <span className="text-rose-400">-${platformFee.toFixed(2)} USDT</span>
                </div>
                <div className="flex justify-between font-bold text-cyan-300 pt-1.5 border-t border-slate-800">
                  <span>Net Payout You Receive:</span>
                  <span className="text-emerald-400 text-sm">${netPayout.toFixed(2)} USDT</span>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={withdrawMutation.isPending || totalAvailable < rules.minimumWithdrawalAmount}
              className="w-full btn-neon-primary py-3 rounded-xl font-bold text-sm mt-2 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {withdrawMutation.isPending ? (
                <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
              ) : (
                <>
                  <span>Submit Payout Request</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}
        </EmailVerificationGate>
      </div>
    </div>
  );
};

export default WithdrawModal;