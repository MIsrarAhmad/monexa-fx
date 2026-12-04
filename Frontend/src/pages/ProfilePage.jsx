// src/pages/ProfilePage.jsx
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { User, Key, Save, CheckCircle, ShieldCheck, Mail, ArrowUpRight, CircleHelp, Bell } from 'lucide-react';
import axiosInstance from '../api/axiosInstance';
import { useAuthStore } from '../store/useAuthStore';
import Navbar from '../components/layout/Navbar';
import Sidebar from '../components/layout/Sidebar';
import BottomNav from '../components/layout/BottomNav';
import Toast from '../components/common/Toast';
import CountryFlag from '../components/common/CountryFlag';
import UserAvatar from '../components/common/UserAvatar';
import { useCountries } from '../hooks/useCountries';
import { profilePictureKey, useProfilePicture } from '../hooks/useProfilePicture';
import { PASSWORD_MIN_LENGTH, PASSWORD_PATTERN, PASSWORD_REQUIREMENTS } from '../utils/passwordPolicy';

const prepareProfilePicture = async (image, dimensions, zoom, horizontal, vertical) => {
  const { width, height } = dimensions;
  const cropSize = Math.min(width, height) / zoom;
  const left = (width - cropSize) * horizontal / 100;
  const top = (height - cropSize) * vertical / 100;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not process this image.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 512, 512);
  context.drawImage(image, left, top, cropSize, cropSize, 0, 0, 512, 512);
  const picture = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  if (!picture || picture.size > 512 * 1024) throw new Error('Could not resize this image. Please choose another one.');
  return picture;
};

const ProfilePictureSettings = ({ user }) => {
  const queryClient = useQueryClient();
  const { data: picture, isError, refetch } = useProfilePicture(user?._id);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dimensions, setDimensions] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [horizontal, setHorizontal] = useState(50);
  const [vertical, setVertical] = useState(50);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const imageRef = useRef(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const handlePictureChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setMessage('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Choose an image smaller than 10 MB.');
      return;
    }
    setDimensions(null);
    setZoom(1);
    setHorizontal(50);
    setVertical(50);
    setConfirmDelete(false);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSave = async () => {
    if (!imageRef.current || !dimensions) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const croppedPicture = await prepareProfilePicture(imageRef.current, dimensions, zoom, horizontal, vertical);
      const formData = new FormData();
      formData.append('picture', croppedPicture, 'profile.jpg');
      await axiosInstance.put('/user/profile-picture', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setPreviewUrl('');
      try {
        await refetch({ throwOnError: true });
        setMessage('Profile picture updated successfully.');
      } catch {
        setError('Picture saved, but could not be reloaded. Please try again.');
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Could not update profile picture.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await axiosInstance.delete('/user/profile-picture');
      queryClient.setQueryData(profilePictureKey(user?._id), null);
      setConfirmDelete(false);
      setMessage('Profile picture deleted successfully.');
    } catch (err) {
      setError(err.response?.data?.error || 'Could not delete profile picture.');
    } finally {
      setBusy(false);
    }
  };

  const minDimension = dimensions ? Math.min(dimensions.width, dimensions.height) : 1;
  const previewWidth = dimensions ? dimensions.width / minDimension * zoom * 100 : 100;
  const previewHeight = dimensions ? dimensions.height / minDimension * zoom * 100 : 100;

  return (
    <div className="mb-5 text-xs">
      <div className="flex flex-wrap items-center gap-4">
        <UserAvatar user={user} className="w-20 h-20 rounded-full border-2 border-cyan-400 bg-slate-800 flex items-center justify-center text-cyan-300 font-bold text-xl shrink-0" />
        <div>
          <label htmlFor="profile-picture" className="inline-block cursor-pointer rounded-xl bg-cyan-900 px-4 py-2 font-bold text-cyan-100 hover:bg-cyan-800">
            Upload or change picture
          </label>
          <input id="profile-picture" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={handlePictureChange} className="sr-only" />
          <p className="mt-1 text-slate-400">JPG, PNG or WebP, up to 10 MB.</p>
          {picture && !previewUrl && !confirmDelete && (
            <button type="button" disabled={busy} onClick={() => { setConfirmDelete(true); setMessage(''); setError(''); }} className="mt-2 text-rose-400 underline">
              Delete picture
            </button>
          )}
        </div>
      </div>
      {previewUrl && (
        <div className="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-4">
          <p className="mb-2 font-semibold text-slate-200">Adjust your picture</p>
          <div className="relative mx-auto h-44 w-44 overflow-hidden rounded-full border-2 border-cyan-400 bg-slate-800">
            <img
              ref={imageRef}
              src={previewUrl}
              alt="Profile picture preview"
              onLoad={(event) => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
              onError={() => { setPreviewUrl(''); setError('Could not open this image.'); }}
              className="absolute"
              style={{ maxWidth: 'none', width: `${previewWidth}%`, height: `${previewHeight}%`, left: `${-(previewWidth - 100) * horizontal / 100}%`, top: `${-(previewHeight - 100) * vertical / 100}%` }}
            />
          </div>
          <div className="mt-4 space-y-3">
            <label htmlFor="picture-zoom" className="block text-slate-300">Zoom</label>
            <input id="picture-zoom" type="range" min="1" max="3" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} disabled={busy} className="w-full accent-cyan-400" />
            <label htmlFor="picture-horizontal" className="block text-slate-300">Horizontal position</label>
            <input id="picture-horizontal" type="range" min="0" max="100" value={horizontal} onChange={(event) => setHorizontal(Number(event.target.value))} disabled={busy} className="w-full accent-cyan-400" />
            <label htmlFor="picture-vertical" className="block text-slate-300">Vertical position</label>
            <input id="picture-vertical" type="range" min="0" max="100" value={vertical} onChange={(event) => setVertical(Number(event.target.value))} disabled={busy} className="w-full accent-cyan-400" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={handleSave} disabled={busy || !dimensions} className="rounded-xl bg-cyan-700 px-4 py-2 font-bold text-white disabled:opacity-50">
              {busy ? 'Saving...' : 'Save picture'}
            </button>
            <button type="button" onClick={() => { setPreviewUrl(''); setError(''); }} disabled={busy} className="rounded-xl border border-slate-600 px-4 py-2 text-slate-200 disabled:opacity-50">
              Cancel
            </button>
          </div>
        </div>
      )}
      {confirmDelete && (
        <div className="mt-3 rounded-xl border border-rose-800 bg-rose-950/40 p-3">
          <p className="text-rose-200">Delete your profile picture?</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={handleDelete} disabled={busy} className="rounded-lg bg-rose-700 px-3 py-2 font-semibold text-white disabled:opacity-50">
              {busy ? 'Deleting...' : 'Confirm delete'}
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)} disabled={busy} className="rounded-lg border border-slate-600 px-3 py-2 text-slate-200 disabled:opacity-50">Cancel</button>
          </div>
        </div>
      )}
      <div>
        {message && <p className="mt-1 text-emerald-400" role="status">{message}</p>}
        {error && <p className="mt-1 text-rose-400" role="alert">{error}</p>}
        {isError && (
          <p className="mt-1 text-rose-400" role="alert">
            Could not load profile picture.{' '}
            <button type="button" onClick={() => refetch()} className="underline">Try again</button>
          </p>
        )}
      </div>
    </div>
  );
};

const PersonalInformationForm = ({ profile, savingProfile, onSave }) => {
  const [name, setName] = useState(profile.name || '');
  const [email, setEmail] = useState(profile.email || '');
  const [fatherName, setFatherName] = useState(profile.fatherName || '');
  const [gender, setGender] = useState(profile.gender || '');
  const [dateOfBirth, setDateOfBirth] = useState(profile.dateOfBirth || '');
  const [country, setCountry] = useState(profile.country || '');
  const { data: countries, isPending: countriesLoading, isError: countriesError, refetch: retryCountries } = useCountries();
  const today = new Date();
  const latestDateOfBirth = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-');

  const handleSubmit = (e) => {
    e.preventDefault();
    const details = { name, email };
    if (fatherName) details.fatherName = fatherName;
    if (gender) details.gender = gender;
    if (dateOfBirth) details.dateOfBirth = dateOfBirth;
    if (country) details.country = country;
    onSave(details);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-sm">
      <div>
        <label htmlFor="profile-name" className="block text-slate-400 mb-1 font-semibold">Full Name</label>
        <input id="profile-name" type="text" value={name} onChange={(e) => setName(e.target.value)} required
          className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-cyan-500" />
      </div>
      <div>
        <label htmlFor="profile-email" className="block text-slate-400 mb-1 font-semibold">Email Address</label>
        <input id="profile-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
          className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-cyan-500" />
        <p className="mt-1 text-slate-400">Changing your email requires verification again before deposits or withdrawals.</p>
        {profile.emailVerified === false && <Link to="/verify-email" state={{ email: profile.email }} className="inline-block mt-2 text-cyan-400 font-bold hover:underline">Verify this email</Link>}
      </div>
      <div>
        <label htmlFor="profile-father-name" className="block text-slate-400 mb-1 font-semibold">Father's Name</label>
        <input id="profile-father-name" type="text" value={fatherName} onChange={(e) => setFatherName(e.target.value)} maxLength={100} required={Boolean(profile.fatherName)} placeholder="Bruce Lee"
          className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-cyan-500" />
      </div>
      <div>
        <label htmlFor="profile-gender" className="block text-slate-400 mb-1 font-semibold">Gender</label>
        <select id="profile-gender" value={gender} onChange={(e) => setGender(e.target.value)} required={Boolean(profile.gender)}
          className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-cyan-500">
          <option value="">Select gender</option>
          <option value="male">Male</option>
          <option value="female">Female</option>
          <option value="other">Other</option>
          <option value="prefer_not_to_say">Prefer not to say</option>
        </select>
      </div>
      <div>
        <label htmlFor="profile-date-of-birth" className="block text-slate-400 mb-1 font-semibold">Date of Birth</label>
        <input id="profile-date-of-birth" type="date" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} required={Boolean(profile.dateOfBirth)} max={latestDateOfBirth} autoComplete="bday"
          className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-cyan-500" />
      </div>
      <div>
        <label htmlFor="profile-country" className="block text-slate-400 mb-1 font-semibold">Country</label>
        <select id="profile-country" value={country} onChange={(e) => setCountry(e.target.value)} required={Boolean(profile.country)} disabled={countriesLoading || countriesError}
          className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-cyan-500 disabled:opacity-60">
          <option value="">{countriesLoading ? 'Loading countries...' : 'Select country'}</option>
          {countries?.map(({ code, name: countryName }) => <option key={code} value={code}>{countryName}</option>)}
        </select>
        {countriesError && (
          <p className="text-rose-400 mt-1" role="alert">
            Could not load countries.{' '}
            <button type="button" onClick={() => retryCountries()} className="underline">Try again</button>
          </p>
        )}
      </div>
      <div>
        <label htmlFor="profile-referral" className="block text-slate-400 mb-1 font-semibold">Referral Code</label>
        <input id="profile-referral" type="text" readOnly value={profile.referralCode || ''}
          className="w-full bg-slate-900/50 border border-slate-800 rounded-xl px-4 py-2.5 text-cyan-400 font-mono font-semibold focus:outline-none cursor-not-allowed" />
      </div>
      <button type="submit" disabled={savingProfile}
        className="btn-neon-primary w-full py-2.5 rounded-xl font-bold flex items-center justify-center gap-2">
        <Save className="w-4 h-4" />
        <span>{savingProfile ? 'Saving Changes...' : 'Save Profile Changes'}</span>
      </button>
    </form>
  );
};

const ProfilePage = () => {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const updateUser = useAuthStore((state) => state.updateUser);
  const queryClient = useQueryClient();
  const profileQueryKey = ['profile', user?._id];
  const { data: profile, isLoading: profileLoading, isError: profileError, refetch: retryProfile } = useQuery({
    queryKey: profileQueryKey,
    queryFn: async () => {
      const res = await axiosInstance.get('/auth/me');
      if (!res.data?.data?.user) throw new Error('Invalid profile response');
      return res.data.data.user;
    },
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const { data: kyc, isPending: kycLoading, isError: kycError, refetch: retryKyc } = useQuery({
    queryKey: ['profile-kyc-status', user?._id],
    refetchOnMount: 'always',
    queryFn: async () => {
      const res = await axiosInstance.get('/kyc/me');
      const status = res.data?.data?.kycStatus;
      if (!['APPROVED', 'PENDING', 'REJECTED', 'UNVERIFIED'].includes(status)) {
        throw new Error('Invalid verification status');
      }
      return status;
    },
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const [savingProfile, setSavingProfile] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  const handleUpdateProfile = async (details) => {
    setSavingProfile(true);
    try {
      const res = await axiosInstance.put('/user/profile', details);

      if (!res.data?.data) throw new Error('Invalid profile update response');
      updateUser(res.data.data);
      queryClient.setQueryData(profileQueryKey, (previous) => ({ ...previous, ...res.data.data }));
      queryClient.invalidateQueries({ queryKey: ['email-verification'] });

      showToast(res.data.message || 'Profile updated successfully!');
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setChangingPassword(true);
    try {
      await axiosInstance.put('/user/change-password', {
        currentPassword,
        newPassword,
      });
      showToast('Password changed successfully!');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to change password');
    } finally {
      setChangingPassword(false);
    }
  };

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
          onLogout={logout}
        />

        <main className="flex-1 min-w-0">
          <div className="relative overflow-hidden rounded-3xl border border-cyan-400/25 bg-gradient-to-br from-[#14334e] via-[#0d2136] to-[#081525] p-5 sm:p-8 mb-5 shadow-[0_24px_70px_rgba(0,0,0,0.28)]">
            <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-32 h-72 w-72 rounded-full border border-cyan-200/10 shadow-[0_0_0_35px_rgba(79,192,226,0.025),0_0_0_70px_rgba(79,192,226,0.025)]" />
            <div className="relative flex flex-col items-start gap-6">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-cyan-300/80">Your account / settings</p>
              <div className="flex max-w-full items-center gap-3 rounded-2xl border border-white/10 bg-[#071728]/60 px-4 py-3">
                <UserAvatar user={user} className="h-12 w-12 shrink-0 rounded-full border border-cyan-300/60 bg-slate-800 flex items-center justify-center text-cyan-200 font-bold" />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-300/70">Account holder</p>
                  <p className="mt-1 break-words text-sm font-bold text-white">{profile?.name || user?.name || 'Investor'} <CountryFlag country={profile ? profile.country : user?.country} /></p>
                </div>
              </div>
              <div className="min-w-0">
                <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Your space, <span className="text-cyan-300">your details.</span></h1>
                <p className="mt-3 max-w-lg text-sm leading-6 text-slate-300">Manage your profile, check your verification and keep your account details up to date.</p>
              </div>
            </div>
          </div>

          <nav aria-label="Account settings sections" className="mb-5 flex flex-wrap gap-2">
            {[
              ['#personal', 'Personal details'],
              ['#security', 'Security'],
              ['#verification-status', 'Verification'],
              ['#account-help', 'Help & updates'],
            ].map(([href, label]) => (
              <a key={href} href={href} className="rounded-full border border-slate-600/70 bg-slate-900/70 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-cyan-400/70 hover:text-cyan-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300">{label}</a>
            ))}
          </nav>

          <section id="verification-status" aria-labelledby="verification-heading" className="scroll-mt-28 mb-5 rounded-2xl border border-cyan-300/15 bg-[#0b1b2c]/85 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-400">Account overview</p>
                <h2 id="verification-heading" className="mt-1 text-lg font-bold text-white">Verification at a glance</h2>
              </div>
              <ShieldCheck className="h-5 w-5 text-cyan-400" aria-hidden="true" />
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-700/70 bg-[#071421]/70 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-white"><Mail className="h-4 w-4 text-cyan-400" aria-hidden="true" /> Email access</div>
                {profileLoading && !profile ? <p role="status" className="mt-2 text-xs text-slate-400">Checking email status...</p> : profileError ? (
                  <p role="alert" className="mt-2 text-xs text-rose-300">Could not load email status. <button type="button" onClick={() => retryProfile()} className="underline">Try again</button></p>
                ) : profile?.emailVerified === false ? (
                  <><p className="mt-2 text-xs leading-5 text-amber-300">Verification needed before deposits or withdrawals.</p><Link to="/verify-email" state={{ email: profile.email }} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:underline">Verify email <ArrowUpRight className="h-3 w-3" aria-hidden="true" /></Link></>
                ) : profile?.emailVerified === true ? <p className="mt-2 text-xs leading-5 text-emerald-300">Email requirement met for deposits and withdrawals.</p> : profile ? <p className="mt-2 text-xs leading-5 text-slate-400">Email status is unavailable. Please refresh the page.</p> : null}
              </div>
              <div className="rounded-xl border border-slate-700/70 bg-[#071421]/70 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-white"><ShieldCheck className="h-4 w-4 text-cyan-400" aria-hidden="true" /> Identity verification</div>
                {kycLoading ? <p role="status" className="mt-2 text-xs text-slate-400">Checking identity status...</p> : kycError ? (
                  <p role="alert" className="mt-2 text-xs text-rose-300">Could not load identity status. <button type="button" onClick={() => retryKyc()} className="underline">Try again</button></p>
                ) : (
                  <><p className={`mt-2 text-xs leading-5 ${kyc === 'APPROVED' ? 'text-emerald-300' : 'text-amber-300'}`}>{{
                    APPROVED: 'Approved',
                    PENDING: 'Under review',
                    REJECTED: 'Changes requested',
                    UNVERIFIED: 'Not submitted',
                  }[kyc]}</p><Link to="/verification" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:underline">View verification <ArrowUpRight className="h-3 w-3" aria-hidden="true" /></Link></>
                )}
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] gap-5 items-start">
            <section id="personal" aria-labelledby="personal-heading" className="scroll-mt-28 neon-card p-5 sm:p-6 rounded-2xl">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-400">01 / Your profile</p>
              <h2 id="personal-heading" className="mt-1 text-lg font-bold text-white flex items-center gap-2">
                <User className="w-4 h-4 text-cyan-400" aria-hidden="true" /> Personal information
              </h2>
              <p className="mt-2 mb-5 text-sm text-slate-400">Your details and profile picture, all in one place.</p>

              <ProfilePictureSettings user={user} />

              {profileLoading ? (
                <p className="text-xs text-slate-400">Loading profile...</p>
              ) : profileError ? (
                <p className="text-xs text-rose-400" role="alert">
                  Could not load profile.{' '}
                  <button type="button" onClick={() => retryProfile()} className="underline">Try again</button>
                </p>
              ) : profile && (
                <PersonalInformationForm profile={profile} savingProfile={savingProfile} onSave={handleUpdateProfile} />
              )}
            </section>

            <div className="space-y-5">
            <section id="security" aria-labelledby="security-heading" className="scroll-mt-28 neon-card p-5 sm:p-6 rounded-2xl">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300/80">02 / Account security</p>
              <h2 id="security-heading" className="mt-1 text-lg font-bold text-white flex items-center gap-2">
                <Key className="w-4 h-4 text-amber-400" aria-hidden="true" /> Security & password
              </h2>
              <p className="mt-2 mb-5 text-sm text-slate-400">Use a unique password to help protect your account.</p>

              <form onSubmit={handleChangePassword} className="space-y-4 text-sm">
                <div>
                  <label htmlFor="current-password" className="block text-slate-400 mb-1 font-semibold">Current Password</label>
                  <input
                    id="current-password"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    placeholder="Enter current password"
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-white font-semibold focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label htmlFor="new-password" className="block text-slate-400 mb-1 font-semibold">New Password</label>
                  <input
                    id="new-password"
                    type="password"
                    autoComplete="new-password"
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
                  <span>{changingPassword ? 'Updating Password...' : 'Update Password'}</span>
                </button>
              </form>
            </section>
            <section id="account-help" aria-labelledby="help-heading" className="scroll-mt-28 rounded-2xl border border-slate-700/70 bg-[#0b1b2c]/80 p-5 sm:p-6">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-400">03 / Stay informed</p>
              <h2 id="help-heading" className="mt-1 text-lg font-bold text-white">Help & updates</h2>
              <div className="mt-4 space-y-4 text-sm text-slate-300">
                <p className="flex items-start gap-3"><Bell className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" /><span>See account notifications using the bell in the top bar.</span></p>
                <div className="flex items-start gap-3"><CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" /><span>Need help? <a href="https://discord.gg/tUM3Urq7" target="_blank" rel="noopener noreferrer" className="font-bold text-cyan-300 hover:underline">Open Discord <span className="sr-only">(opens in a new tab)</span></a></span></div>
              </div>
            </section>
            </div>
          </div>
        </main>
      </div>

      <BottomNav />
      <Toast message={toastMsg} />
    </div>
  );
};

export default ProfilePage;