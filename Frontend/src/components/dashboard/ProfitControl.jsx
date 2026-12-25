import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axiosInstance from '../../api/axiosInstance';

const errorMessage = (error) => error.response?.data?.error
  || 'The result could not be confirmed. Retry the same action before making another change.';

export const ProfitControlPanel = ({ active = true }) => {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(null);
  const [error, setError] = useState('');
  const { data: control, isLoading, isError, refetch } = useQuery({
    queryKey: ['profit-control'],
    queryFn: async () => (await axiosInstance.get('/admin/profit-control')).data.data,
    enabled: active,
    refetchInterval: active ? 15000 : false,
  });
  const update = useMutation({
    mutationFn: async (payload) => (await axiosInstance.put('/admin/profit-control', payload)).data,
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ['profit-control'] });
      queryClient.invalidateQueries({ queryKey: ['adminUserOverview'] });
      queryClient.invalidateQueries({ queryKey: ['adminFinancialLedgerUser'] });
      setAttempt(null);
      setError('');
      setDialogOpen(false);
      setSubject('');
      setMessage('');
      if (response.data.dispatchId) window.alert('Profit paused. The email has been queued; check announcement history for delivery status.');
    },
    onError: (requestError) => {
      setError(errorMessage(requestError));
      if (requestError.response && requestError.response.status < 500) setAttempt(null);
    },
  });
  const submit = (paused) => {
    const payload = attempt || { requestId: crypto.randomUUID(), paused, ...(paused ? { subject: subject.trim(), message: message.trim() } : {}) };
    setAttempt(payload);
    update.mutate(payload);
  };
  return (
    <section className="neon-card rounded-2xl border border-slate-800 p-5">
      <h3 className="font-bold text-white">Investment profit control</h3>
      <p className="mt-2 text-xs leading-5 text-slate-400">
        Pauses daily investment profit and passive referral income for every user. Direct referral bonuses follow existing rules.
        No paused-period income is credited after resuming; a new 24-hour cycle starts. Individual pauses remain in effect.
      </p>
      {isError ? (
        <p role="alert" className="mt-3 text-xs text-rose-300">
          Could not load profit status. <button type="button" className="underline" onClick={() => refetch()}>Retry</button>
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-200">{isLoading ? 'Loading status...' : control?.paused ? 'All profit paused' : 'Profit running'}</span>
          {control && (
            <button type="button" disabled={update.isPending || Boolean(attempt)} onClick={() => {
              if (control.paused) {
                if (window.confirm('Resume profit for all users who are not individually paused?')) submit(false);
              } else setDialogOpen(true);
            }} className="rounded-lg border border-amber-700 px-3 py-2 text-xs font-bold text-amber-200 disabled:opacity-50">
              {control.paused ? 'Resume all profit' : 'Stop all profit'}
            </button>
          )}
        </div>
      )}
      {error && !dialogOpen && <p role="alert" className="mt-3 text-xs text-rose-300">{error} {attempt && <button type="button" onClick={() => submit(attempt.paused)} className="underline">Retry</button>}</p>}
      {dialogOpen && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="profit-pause-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-[#0b1322] p-5">
            <h2 id="profit-pause-title" className="text-lg font-bold text-white">Stop all profit and email users</h2>
            <p className="mt-2 text-xs leading-5 text-slate-400">Write the subject and complete message below. Emails are queued for registered users; SMTP acceptance does not guarantee delivery. Subject: 3–100 characters. Message: 5–131,072 characters. Maximum 256 KB per request.</p>
            <label htmlFor="profit-pause-subject" className="mt-4 block text-xs font-bold text-slate-300">Email subject</label>
            <input id="profit-pause-subject" type="text" maxLength={100} value={subject} onChange={(event) => setSubject(event.target.value)} disabled={Boolean(attempt) || update.isPending} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-white" />
            <label htmlFor="profit-pause-message" className="mt-4 block text-xs font-bold text-slate-300">Email message</label>
            <textarea id="profit-pause-message" value={message} onChange={(event) => setMessage(event.target.value)} disabled={Boolean(attempt) || update.isPending} rows={10} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-white" />
            {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={update.isPending || Boolean(attempt)} onClick={() => { setDialogOpen(false); setError(''); }} className="rounded-lg border border-slate-600 px-4 py-2 text-xs text-slate-200 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={update.isPending || (!attempt && (subject.trim().length < 3 || message.trim().length < 5 || message.length > 131072))} onClick={() => submit(true)} className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                {update.isPending ? 'Saving...' : attempt ? 'Retry same request' : 'Confirm stop and queue email'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
};

export const ProfitUserButton = ({ user }) => {
  const queryClient = useQueryClient();
  const [attempt, setAttempt] = useState(null);
  const [error, setError] = useState('');
  const update = useMutation({
    mutationFn: async (payload) => axiosInstance.put(`/admin/profit-control/users/${user.userId}`, payload),
    onSuccess: () => {
      setAttempt(null);
      setError('');
      queryClient.invalidateQueries({ queryKey: ['adminUserOverview'] });
      queryClient.invalidateQueries({ queryKey: ['adminFinancialLedgerUser'] });
    },
    onError: (requestError) => {
      setError(errorMessage(requestError));
      if (requestError.response && requestError.response.status < 500) setAttempt(null);
    },
  });
  const submit = () => {
    const payload = attempt || { requestId: crypto.randomUUID(), paused: !user.adminProfitPaused };
    if (!attempt && !window.confirm(`${payload.paused ? 'Stop' : 'Resume'} profit and passive referral income for ${user.email}? Global pause still takes precedence.`)) return;
    setAttempt(payload);
    update.mutate(payload);
  };
  return (
    <div className="inline-block">
      <button type="button" disabled={update.isPending} onClick={submit} className="mb-2 ml-1 rounded-lg border border-amber-700 px-2.5 py-1.5 text-amber-300 disabled:opacity-50">
        {attempt ? 'Retry profit action' : user.adminProfitPaused ? 'Resume profit' : 'Stop profit'}
      </button>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </div>
  );
};
