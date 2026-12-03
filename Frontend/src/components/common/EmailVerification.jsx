import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import axiosInstance from '../../api/axiosInstance';
import { useAuthStore } from '../../store/useAuthStore';

const useEmailVerification = () => {
  const userId = useAuthStore((state) => state.user?._id);
  return useQuery({
    queryKey: ['email-verification', userId],
    queryFn: async () => {
      const { data } = await axiosInstance.get('/auth/me');
      const user = data?.data?.user;
      if (!user || typeof user.emailVerified !== 'boolean') throw new Error('Invalid verification status');
      if (useAuthStore.getState().user?._id === userId) useAuthStore.getState().updateUser(user);
      return user;
    },
    enabled: Boolean(userId),
    refetchOnMount: 'always',
  });
};

const VerificationNotice = ({ user }) => (
  <div role="status" className="p-4 rounded-xl bg-amber-950/40 border border-amber-800/60 text-sm text-slate-200 space-y-2">
    <h3 className="font-bold text-amber-200">Verify your email before moving funds</h3>
    <p>Check <strong className="text-white">{user.email}</strong> for your verification link, including the Spam or Junk folder.</p>
    <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-bold">
      <Link to="/verify-email" state={{ email: user.email }} className="text-cyan-400 hover:underline">Resend verification link</Link>
      <Link to="/profile" className="text-cyan-400 hover:underline">Check or change email</Link>
    </div>
  </div>
);

export const EmailVerificationBanner = () => {
  const { data } = useEmailVerification();
  return data?.emailVerified === false ? <div className="mb-6"><VerificationNotice user={data} /></div> : null;
};

export const EmailVerificationGate = ({ children }) => {
  const { data, isFetching, isError, refetch } = useEmailVerification();
  if (isFetching) return <div role="status" className="p-6 text-center text-xs text-slate-400">Checking email verification...</div>;
  if (isError || !data) {
    return (
      <div role="alert" className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/60 text-sm text-slate-300 space-y-3">
        <p>Could not check your email verification. Please try again before moving funds.</p>
        <button type="button" onClick={() => refetch()} className="btn-neon-outline px-4 py-2 rounded-xl text-xs font-bold">Retry</button>
      </div>
    );
  }
  return data.emailVerified ? children : <VerificationNotice user={data} />;
};
