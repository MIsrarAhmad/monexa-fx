import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MailCheck, ShieldAlert } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import axiosInstance from '../api/axiosInstance';
import { useAuthStore } from '../store/useAuthStore';

const VerifyEmail = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [email, setEmail] = useState(location.state?.email || user?.email || '');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [verified, setVerified] = useState(false);
  const [emailRequested, setEmailRequested] = useState(false);

  const verify = async () => {
    setLoading(true);
    setError('');
    try {
      await axiosInstance.post('/auth/verify-email', { token });
      await queryClient.invalidateQueries({ queryKey: ['email-verification'] });
      setMessage('Email verified successfully. Return to your dashboard or sign in to continue.');
      setVerified(true);
      navigate('/verify-email', { replace: true, state: { email } });
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not verify your email. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const resend = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const response = await axiosInstance.post('/auth/resend-verification', { email });
      setMessage(response.data.message);
      setEmailRequested(true);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not send the verification email. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060a12] flex items-center justify-center p-4">
      <div className="neon-card bg-[#0b1322]/90 max-w-md w-full p-8 rounded-2xl border border-cyan-500/30">
        <div className="text-center mb-6">
          <MailCheck className="w-10 h-10 text-cyan-400 mx-auto mb-3" aria-hidden="true" />
          <h1 className="text-2xl font-extrabold text-white">Verify your email</h1>
          <p className="text-sm text-slate-400 mt-2">{token ? 'Confirm your email address to continue.' : 'You can sign in now. Confirm your email before depositing or withdrawing.'}</p>
        </div>
        {error && (
          <div role="alert" className="mb-4 p-3 rounded-xl bg-rose-950/60 border border-rose-800/80 text-rose-300 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" /> {error}
          </div>
        )}
        {message && <div role="status" className="mb-4 p-3 rounded-xl bg-cyan-950/40 border border-cyan-800 text-cyan-200 text-sm">{message}</div>}
        {token && (
          <>
            <button type="button" onClick={verify} disabled={loading} className="w-full btn-neon-primary py-3 rounded-xl font-bold text-sm disabled:opacity-50">
              {loading ? 'Please wait...' : 'Confirm email address'}
            </button>
            {error && <Link to="/verify-email" replace state={{ email }} onClick={() => setError('')} className="block text-center text-xs text-cyan-400 font-bold mt-4 hover:underline">Request a new verification link</Link>}
          </>
        )}
        {!token && !verified && !emailRequested && (
          <>
            <form onSubmit={resend} className="space-y-3">
              <label htmlFor="verification-email" className="block text-xs font-semibold text-slate-300">Enter your email address to request a verification link.</label>
              <input id="verification-email" type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none" />
              <button type="submit" disabled={loading} className="w-full btn-neon-outline py-3 rounded-xl font-bold text-sm disabled:opacity-50">
                {loading ? 'Please wait...' : 'Send verification email'}
              </button>
            </form>
            <p className="text-xs text-slate-400 mt-4">After requesting a link, check your Inbox and Spam or Junk folder. Use the newest link; it expires after 24 hours.</p>
            {user && <Link to="/profile" className="block text-center text-xs text-cyan-400 font-bold mt-4 hover:underline">Update your email in profile</Link>}
          </>
        )}
        {!token && !verified && emailRequested && (
          <>
            <p className="text-xs text-slate-400">Check your Inbox and Spam or Junk folder. The newest link expires after 24 hours.</p>
            <button type="button" onClick={() => { setEmailRequested(false); setMessage(''); }} className="block text-center text-xs text-cyan-400 font-bold mt-4 hover:underline">
              Didn't receive the email? Request another
            </button>
          </>
        )}
        {!token && <Link to={user ? (user.role === 'admin' ? '/admin' : '/dashboard-home') : '/login'} className="block text-center text-xs text-cyan-400 font-bold mt-6 hover:underline">{user ? 'Return to dashboard' : 'Sign in now'}</Link>}
      </div>
    </div>
  );
};

export default VerifyEmail;
