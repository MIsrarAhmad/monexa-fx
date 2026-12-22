import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axiosInstance from '../../api/axiosInstance';
import { useAuthStore } from '../../store/useAuthStore';

export default function PlanUpgrade() {
  const user = useAuthStore((state) => state.user);
  const updateUser = useAuthStore((state) => state.updateUser);
  const queryClient = useQueryClient();
  const [dismissed, setDismissed] = useState(false);
  const { data: wallet } = useQuery({
    queryKey: ['wallet'],
    queryFn: async () => (await axiosInstance.get('/wallet/me')).data.data,
    enabled: user?.investmentPlan === 'MICRO',
    refetchInterval: 30000,
  });
  const upgrade = useMutation({
    mutationFn: async () => (await axiosInstance.post('/user/investment-plan/upgrade')).data,
    onSuccess: (response) => {
      updateUser({ investmentPlan: 'MACRO' });
      queryClient.invalidateQueries({ queryKey: ['wallet'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawInfo'] });
      queryClient.invalidateQueries({ queryKey: ['wallet-topup-info'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      window.alert(response.message);
    },
  });
  if (user?.investmentPlan !== 'MICRO' || !wallet || dismissed
    || wallet.mainBalance + wallet.profitBalance < 300) return null;
  const transfer = Math.max(0, 300 - wallet.mainBalance);
  const remaining = wallet.profitBalance - transfer;
  return (
    <section className="mb-6 rounded-2xl border border-cyan-700/70 bg-cyan-950/25 p-5" aria-labelledby="plan-upgrade-title">
      <p className="text-xs font-bold uppercase tracking-widest text-cyan-400">Your choice</p>
      <h2 id="plan-upgrade-title" className="mt-1 text-lg font-bold text-white">Stay Micro or move to Macro</h2>
      <p className="mt-2 text-sm leading-6 text-slate-300">Your investment and retained profit have reached $300. You can stay on Micro, or choose Macro. Referral balance is not used for conversion.</p>
      <p className="mt-2 text-xs text-slate-400">If you convert now: investment ${Math.max(300, wallet.mainBalance).toFixed(2)}, retained profit ${Math.max(0, remaining).toFixed(2)}. Macro&apos;s $50 profit withdrawal rule will apply; existing principal above $300 remains principal.</p>
      {upgrade.isError && <p role="alert" className="mt-3 text-xs text-rose-300">{upgrade.error.response?.data?.error || 'Could not convert your plan. Please try again.'}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" onClick={() => setDismissed(true)} className="rounded-lg border border-slate-600 px-4 py-2 text-xs font-bold text-slate-200">Stay Micro</button>
        <button type="button" disabled={upgrade.isPending} onClick={() => {
          if (window.confirm('Convert your account to Macro? The Macro $50 profit withdrawal rule will apply. This cannot be undone.')) upgrade.mutate();
        }} className="rounded-lg bg-cyan-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-50">{upgrade.isPending ? 'Converting...' : 'Convert to Macro'}</button>
      </div>
    </section>
  );
}
