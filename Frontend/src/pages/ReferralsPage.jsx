// src/pages/ReferralsPage.jsx
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Users,
  Share2,
  Copy,
  Check,
  DollarSign,
  Award,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  HelpCircle,
} from 'lucide-react';
import axiosInstance from '../api/axiosInstance';
import { useAuthStore } from '../store/useAuthStore';
import InformationPageLayout from '../components/layout/InformationPageLayout';
import Toast from '../components/common/Toast';

const FRONTEND_URL = 'https://monexafx.com';

const ReferralsPage = () => {
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isUser = useAuthStore((state) => state.isAuthenticated && state.role === 'user' && Boolean(state.user?._id));

  const [copied, setCopied] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const { data: wallet } = useQuery({
    queryKey: ['wallet', user?._id],
    enabled: isUser,
    queryFn: async () => {
      const res = await axiosInstance.get('/wallet/me');
      return res.data.data;
    },
  });

  const { data: referralData } = useQuery({
    queryKey: ['referrals', user?._id],
    enabled: isUser,
    queryFn: async () => {
      const res = await axiosInstance.get('/referrals/my-tree');
      return res.data.data;
    },
  });

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  const handleCopyReferral = () => {
    const link = `${FRONTEND_URL}/register?ref=${referralData?.referralCode || user?.referralCode || ''}`;
    navigator.clipboard.writeText(link);
    setCopied(true);
    showToast('Referral invitation link copied to clipboard!');
    setTimeout(() => setCopied(false), 2000);
  };

  const referralBalance = wallet?.referralBalance || 0;

  return (
    <InformationPageLayout>
          {/* Header Banner */}
          <div className="relative overflow-hidden rounded-2xl neon-card p-6 mb-6 border border-cyan-500/30">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                Direct Referral Program
              </span>
              <span className="bg-cyan-900/50 text-cyan-300 text-[10px] px-2 py-0.5 rounded-full border border-cyan-700">
                $25 or $50 Direct Bonus
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-white flex items-center gap-2">
              <Users className="w-7 h-7 text-cyan-400" /> Direct Sponsor Referral Program
            </h1>
            <p className="text-xs md:text-sm text-slate-400 mt-1">
              Direct bonuses depend on both members' plans. Micro accounts do not earn daily passive referral income.
            </p>
          </div>

          {/* Invitation Link & Earnings Stats */}
          {isUser ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <div className="lg:col-span-2 neon-card p-6 rounded-2xl border border-slate-800">
              <h3 className="text-base font-bold text-white mb-2 flex items-center gap-2">
                <Share2 className="w-5 h-5 text-cyan-400" /> Share Your Referral Link
              </h3>
              <p className="text-xs text-slate-300 mb-4">
                Invite friends and investors using your unique URL. Bonuses auto-credit to your account once your direct referral completes a $300+ deposit and maintains it for 24 hours.
              </p>

              <div className="flex items-center gap-2 mb-6">
                <input
                  type="text"
                  readOnly
                  value={`${FRONTEND_URL}/register?ref=${referralData?.referralCode || user?.referralCode || ''}`}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-2.5 text-xs text-cyan-300 font-mono focus:outline-none"
                />
                <button
                  onClick={handleCopyReferral}
                  className="btn-neon-primary px-5 py-2.5 rounded-xl text-xs font-bold shrink-0 flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>Copy Link</span>
                </button>
              </div>
              {/* Reward Highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-800 pt-4">
                <div className="bg-slate-900/60 p-4 rounded-xl border border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-slate-400 font-semibold">One-Time Direct Bonus</span>
                    <span className="text-[10px] bg-emerald-950 text-emerald-400 px-2 py-0.5 rounded-full border border-emerald-800 font-bold">
                      Flat Payout
                    </span>
                  </div>
                  <span className="text-xl font-extrabold text-emerald-400">{user?.investmentPlan === 'MICRO' ? '$25.00 USDT' : '$25 – $50 USDT'}</span>
                  <span className="text-[11px] text-slate-400 block mt-1">On minimum $300 deposit after 24h</span>
                </div>

                <div className="bg-slate-900/60 p-4 rounded-xl border border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-slate-400 font-semibold">Daily Passive Reward</span>
                    <span className="text-[10px] bg-cyan-950 text-cyan-300 px-2 py-0.5 rounded-full border border-cyan-800 font-bold">
                      Recurring
                    </span>
                  </div>
                  <span className="text-xl font-extrabold text-cyan-400">{user?.investmentPlan === 'MICRO' ? 'Not available' : '$0.20 USDT / day'}</span>
                  <span className="text-[11px] text-slate-400 block mt-1">For eligible Macro referrers per active referred client</span>
                </div>
              </div>
            </div>

            {/* Network Earnings Counter */}
            <div className="neon-card p-6 rounded-2xl flex flex-col justify-between border border-slate-800">
              <div>
                <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                  <Award className="w-5 h-5 text-amber-400" /> Referral Earnings
                </h3>
                <div className="space-y-3">
                  <div className="bg-slate-900/60 p-4 rounded-xl border border-slate-800 flex justify-between items-center">
                    <span className="text-xs text-slate-400">Total Direct Referrals</span>
                    <span className="text-base font-bold text-white">{referralData?.totalReferredUsers || 0} Investors</span>
                  </div>
                  <div className="bg-slate-900/60 p-4 rounded-xl border border-slate-800 flex justify-between items-center">
                    <span className="text-xs text-slate-400">Earned Referral Commission</span>
                    <span className="text-base font-bold text-emerald-400">${referralBalance.toFixed(2)} USDT</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 p-3 bg-slate-900/40 rounded-xl border border-slate-800 text-[11px] text-slate-400 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <span>Referral earnings accumulate directly into your withdrawable wallet balance.</span>
              </div>
            </div>
          </div>

          ) : (
            <div className="neon-card p-6 rounded-2xl border border-slate-800 mb-6 text-xs text-slate-300">
              <p>{isAuthenticated ? 'Personal referral details are available for user accounts.' : 'Sign in to view your personal referral link and earnings.'}</p>
              {!isAuthenticated && <Link to="/login" className="inline-block mt-3 text-cyan-400 font-semibold underline">Sign In</Link>}
            </div>
          )}

          {/* Program Rules & Qualification Criteria */}
          <div className="space-y-4 text-xs">
            {/* Qualification Rules */}
            <div className="neon-card p-6 rounded-2xl border border-cyan-500/20">
              <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-cyan-400" /> Qualification & Reward Criteria
              </h3>

              <div className="space-y-3 text-slate-300">
                <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-800 flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full bg-cyan-950 text-cyan-300 flex items-center justify-center font-bold text-xs shrink-0 border border-cyan-800">
                    1
                  </div>
                  <div>
                    <span className="font-bold text-white block text-xs">Minimum Deposit Requirement</span>
                    <span className="text-slate-400 text-[11px]">
                      The referred investor (User B) must deposit a minimum of <strong>$300 USDT</strong> using your referral link.
                    </span>
                  </div>
                </div>

                <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-800 flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full bg-cyan-950 text-cyan-300 flex items-center justify-center font-bold text-xs shrink-0 border border-cyan-800">
                    2
                  </div>
                  <div>
                    <span className="font-bold text-white block text-xs">24-Hour Holding Period</span>
                    <span className="text-slate-400 text-[11px]">
                      The referred user must maintain a main balance of at least <strong>$300 USDT</strong> and make no withdrawal for <strong>at least 24 hours</strong> before the applicable bonus is credited.
                    </span>
                  </div>
                </div>

                <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-800 flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full bg-cyan-950 text-cyan-300 flex items-center justify-center font-bold text-xs shrink-0 border border-cyan-800">
                    3
                  </div>
                  <div>
                    <span className="font-bold text-white block text-xs">Daily $0.20 Reward Credit</span>
                    <span className="text-slate-400 text-[11px]">
                      For Macro referrers, the first <strong>$0.20 USDT</strong> reward is credited 24 hours after qualification, then every 24 hours while the referral's main balance remains at least $300. Micro referrers do not receive passive rewards.
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Direct Sponsor Rule Example (User A -> User B -> User C) */}
            <div className="neon-card p-6 rounded-2xl border border-slate-800">
              <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-amber-400" /> How Referral Payouts Work (Example Breakdown)
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* User A -> User B Case */}
                <div className="p-4 bg-slate-900/80 rounded-xl border border-emerald-900/50 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Direct Referral Payout (User A ➔ User B)</span>
                  </div>
                  <p className="text-slate-300 text-[11px] leading-relaxed">
                    If <strong>User B</strong> registers under <strong>User A</strong>, deposits $300+, and holds for 24 hours:
                  </p>
                  <ul className="text-[11px] text-emerald-300 space-y-1 font-semibold pl-2">
                    <li>• Micro referrer: <strong>$25 USDT</strong>, regardless of B's plan.</li>
                    <li>• Macro referrer: <strong>$25 for Micro B, $50 for Macro B</strong>; eligible passive rewards apply.</li>
                  </ul>
                </div>

                {/* User B -> User C Case (No override for User A) */}
                <div className="p-4 bg-slate-900/80 rounded-xl border border-rose-900/50 space-y-2">
                  <div className="flex items-center gap-2 text-rose-400 font-bold text-xs">
                    <XCircle className="w-4 h-4" />
                    <span>Indirect Generation Rule (User B ➔ User C)</span>
                  </div>
                  <p className="text-slate-300 text-[11px] leading-relaxed">
                    If <strong>User C</strong> registers under <strong>User B</strong>:
                  </p>
                  <ul className="text-[11px] text-slate-300 space-y-1 pl-2">
                    <li>• <strong>User B</strong> receives the applicable direct reward according to both plans.</li>
                    <li className="text-rose-400 font-bold">• <strong>User A receives NOTHING</strong> from User C's deposit.</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
      <Toast message={toastMsg} />
    </InformationPageLayout>
  );
};

export default ReferralsPage;