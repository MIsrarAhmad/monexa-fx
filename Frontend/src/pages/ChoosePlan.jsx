import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import axiosInstance from '../api/axiosInstance';
import { useAuthStore } from '../store/useAuthStore';

const plans = [
  {
    id: 'MICRO', label: 'Micro', range: '$100 – $200', subtitle: 'Initial investment',
    points: ['$30 investment profit unlocks withdrawals', '$25 qualifying direct referral bonus', 'No daily passive referral income'],
  },
  {
    id: 'MACRO', label: 'Macro', range: '$300+', subtitle: 'Initial investment',
    points: ['$50 profit target after the initial period', 'Up to $50 qualifying direct referral bonus', 'Eligible for daily passive referral income'],
  },
];

export default function ChoosePlan() {
  const navigate = useNavigate();
  const updateUser = useAuthStore((state) => state.updateUser);
  const [selected, setSelected] = useState('');
  const choose = useMutation({
    mutationFn: async (plan) => (await axiosInstance.post('/user/investment-plan', { plan })).data,
    onSuccess: (response) => {
      updateUser({ investmentPlan: response.data.investmentPlan });
      navigate('/dashboard-home', { replace: true });
    },
  });
  return (
    <main className="min-h-screen bg-[#060a12] px-4 py-10 text-slate-100 sm:py-16">
      <div className="mx-auto max-w-4xl">
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-cyan-400">MonexaFX · Account setup</p>
        <h1 className="mt-4 text-3xl font-extrabold text-white sm:text-4xl">Choose your investment plan</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Choose once before depositing. Micro members can later choose to move to Macro when investment plus retained profit reaches $300.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-2" role="radiogroup" aria-label="Investment plan">
          {plans.map((plan) => (
            <button type="button" key={plan.id} role="radio" aria-checked={selected === plan.id}
              onClick={() => setSelected(plan.id)}
              className={`rounded-2xl border p-6 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${selected === plan.id ? 'border-cyan-400 bg-cyan-950/30' : 'border-slate-700 bg-slate-900/70 hover:border-slate-500'}`}>
              <span className="text-xs font-bold uppercase tracking-widest text-cyan-400">{plan.label} account</span>
              <strong className="mt-4 block text-3xl text-white">{plan.range}</strong>
              <span className="text-xs text-slate-400">{plan.subtitle}</span>
              <ul className="mt-6 space-y-3 text-sm text-slate-300">{plan.points.map((point) => <li key={point} className="flex gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-cyan-400" />{point}</li>)}</ul>
            </button>
          ))}
        </div>
        <p className="mt-5 text-xs leading-5 text-slate-400">The initial 24-hour withdrawal period, verification requirements, platform fee, and other applicable terms still apply. Daily profit uses complete $100 steps of investment plus retained profit and is not guaranteed.</p>
        {choose.isError && <p role="alert" className="mt-4 text-sm text-rose-300">{choose.error.response?.data?.error || 'Could not select your plan. Please try again.'}</p>}
        <button type="button" disabled={!selected || choose.isPending} onClick={() => choose.mutate(selected)}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-40">
          {choose.isPending ? 'Saving...' : 'Confirm plan'} <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </main>
  );
}
