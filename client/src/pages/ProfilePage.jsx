import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import LocationSelector from '../components/LocationSelector';
import ReviewList from '../components/ReviewList';
import { useAuth } from '../context/AuthContext';
import { api, resolveImageUrl } from '../services/api';

const makeProfileDraft = (user) => ({
  name: user?.name || '',
  avatar: user?.avatar || '',
  phone: user?.phone || '',
  gender: user?.gender || '',
  bio: user?.bio || '',
  preferredLocation: user?.preferredLocation || null
});

const formatDate = (date) => {
  if (!date) return 'Unavailable';
  const parsedDate = new Date(date);
  return Number.isNaN(parsedDate.getTime())
    ? 'Unavailable'
    : parsedDate.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
};

export default function ProfilePage({ onOpenAuthModal }) {
  const { user, updateProfile, logout } = useAuth();
  const [draft, setDraft] = useState(() => makeProfileDraft(user));
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileMessage, setProfileMessage] = useState('');
  const [completedRentals, setCompletedRentals] = useState(null);
  const [rentalsLoading, setRentalsLoading] = useState(true);
  const [rentalsError, setRentalsError] = useState('');
  const [reviewData, setReviewData] = useState(null);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewsError, setReviewsError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');

  useEffect(() => {
    setDraft(makeProfileDraft(user));
    setAvatarFile(null);
    setAvatarPreview('');
  }, [user]);

  useEffect(() => {
    if (!avatarPreview) return undefined;
    return () => URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);

  useEffect(() => {
    let active = true;
    const fetchCompletedRentals = async () => {
      if (!user) {
        setRentalsLoading(false);
        return;
      }

      try {
        setRentalsLoading(true);
        setRentalsError('');
        const role = user.role === 'lender' ? 'lender' : 'borrower';
        const bookings = await api.getBookings(role);
        if (active) {
          setCompletedRentals(bookings.filter((booking) => booking.status === 'completed').length);
        }
      } catch (err) {
        if (active) setRentalsError(err.message || 'Could not load completed rentals.');
      } finally {
        if (active) setRentalsLoading(false);
      }
    };

    fetchCompletedRentals();
    return () => {
      active = false;
    };
  }, [user?._id, user?.role]);

  useEffect(() => {
    let active = true;
    const fetchReviews = async () => {
      if (!user?._id) {
        setReviewsLoading(false);
        return;
      }
      try {
        setReviewsLoading(true);
        setReviewsError('');
        const data = await api.getUserReviews(user._id);
        if (active) setReviewData(data);
      } catch (err) {
        if (active) setReviewsError(err.message || 'Could not load your reviews.');
      } finally {
        if (active) setReviewsLoading(false);
      }
    };

    fetchReviews();
    return () => {
      active = false;
    };
  }, [user?._id]);

  const handleProfileChange = (event) => {
    const { name, value } = event.target;
    setDraft((current) => ({ ...current, [name]: value }));
  };

  const handleAvatarChange = (event) => {
    const file = event.target.files?.[0];
    setProfileError('');
    setProfileMessage('');
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setProfileError('Profile picture must be 5MB or smaller.');
      event.target.value = '';
      return;
    }

    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    setProfileError('');
    setProfileMessage('');
    setSavingProfile(true);

    try {
      let avatar = draft.avatar;
      if (avatarFile) {
        const upload = await api.uploadImage(avatarFile);
        avatar = upload.url;
      }

      await updateProfile({
        name: draft.name,
        avatar,
        phone: draft.phone,
        gender: draft.gender,
        bio: draft.bio,
        preferredLocation: draft.preferredLocation
      });
      setProfileMessage('Your profile was updated.');
    } catch (err) {
      setProfileError(err.message || 'Failed to update your profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (event) => {
    event.preventDefault();
    setPasswordError('');
    setPasswordMessage('');

    if (newPassword !== confirmNewPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setChangingPassword(true);
    try {
      const result = await api.changePassword({
        currentPassword,
        newPassword,
        confirmNewPassword
      });
      setPasswordMessage(result.message || 'Password changed. Please sign in again.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      logout();
    } catch (err) {
      setPasswordError(err.message || 'Failed to change your password.');
    } finally {
      setChangingPassword(false);
    }
  };

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <span className="material-symbols-outlined text-5xl text-primary">account_circle</span>
        <h1 className="text-xl font-bold font-display text-on-primary-soft">Sign in to manage your profile</h1>
        {passwordMessage && (
          <p role="status" className="p-3 rounded-xl bg-primary-soft text-primary text-sm">
            {passwordMessage}
          </p>
        )}
        <button
          type="button"
          onClick={() => onOpenAuthModal?.('login')}
          className="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-bold shadow-xs hover:bg-primary transition-colors"
        >
          Sign In
        </button>
      </main>
    );
  }

  const avatarSrc = avatarPreview || resolveImageUrl(draft.avatar);
  const initials = draft.name ? draft.name.trim().charAt(0).toUpperCase() : 'U';
  const roleLabel = user.role.charAt(0).toUpperCase() + user.role.slice(1);

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 w-full flex flex-col gap-6">
      <header className="bg-surface-bright rounded-3xl p-6 border border-outline-variant shadow-xs">
        <p className="text-xs font-bold uppercase tracking-wider text-primary">Account</p>
        <h1 className="text-2xl font-display font-bold text-on-primary-soft mt-1">My Profile</h1>
        <p className="text-sm text-on-surface-variant mt-1">Manage your profile details and account security.</p>
      </header>

      <section className="bg-surface-bright rounded-3xl p-6 border border-outline-variant shadow-xs">
        <h2 className="text-lg font-display font-bold text-on-primary-soft mb-5">Profile information</h2>
        {profileError && (
          <p role="alert" className="mb-4 p-3 rounded-xl bg-error-container text-on-error-container text-sm">{profileError}</p>
        )}
        {profileMessage && (
          <p role="status" className="mb-4 p-3 rounded-xl bg-primary-soft text-primary text-sm">{profileMessage}</p>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-20 h-20 rounded-full bg-primary text-on-primary flex items-center justify-center font-bold text-2xl border-2 border-primary overflow-hidden">
              {avatarSrc ? (
                <img src={avatarSrc} alt={`${draft.name || 'Account'} profile`} className="w-full h-full object-cover" />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <div className="space-y-1">
              <label htmlFor="profile-avatar" className="block text-xs font-bold text-on-surface">Profile picture</label>
              <input
                id="profile-avatar"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleAvatarChange}
                className="block max-w-full text-xs text-on-surface-variant file:mr-3 file:px-3 file:py-2 file:rounded-full file:border file:border-outline-variant file:bg-surface-bright file:text-on-surface file:font-semibold"
              />
              <p className="text-[11px] text-on-surface-variant">JPEG, PNG, WebP or GIF; maximum 5MB.</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block text-xs font-bold text-on-surface">
              Full name
              <input
                name="name"
                value={draft.name}
                onChange={handleProfileChange}
                maxLength={100}
                required
                className="mt-1.5 w-full rounded-xl border border-outline-variant bg-background px-3 py-2.5 text-sm font-normal focus:outline-none focus:border-primary"
              />
            </label>
            <div>
              <label htmlFor="profile-email" className="block text-xs font-bold text-on-surface">Registered email</label>
              <input
                id="profile-email"
                value={user.email}
                readOnly
                className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2.5 text-sm text-on-surface-variant"
              />
              <p className="mt-1 text-[11px] text-on-surface-variant">
                {user.isEmailVerified ? 'Email verified' : 'Email not verified'}
              </p>
            </div>
            <label className="block text-xs font-bold text-on-surface">
              Account role
              <input value={roleLabel} readOnly className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2.5 text-sm font-normal text-on-surface-variant" />
            </label>
            <label className="block text-xs font-bold text-on-surface">
              Phone number <span className="font-normal text-on-surface-variant">(optional)</span>
              <input
                name="phone"
                type="tel"
                value={draft.phone}
                onChange={handleProfileChange}
                maxLength={30}
                autoComplete="tel"
                className="mt-1.5 w-full rounded-xl border border-outline-variant bg-background px-3 py-2.5 text-sm font-normal focus:outline-none focus:border-primary"
              />
            </label>
            <label className="block text-xs font-bold text-on-surface">
              Gender <span className="font-normal text-on-surface-variant">(optional)</span>
              <input
                name="gender"
                value={draft.gender}
                onChange={handleProfileChange}
                maxLength={40}
                autoComplete="off"
                className="mt-1.5 w-full rounded-xl border border-outline-variant bg-background px-3 py-2.5 text-sm font-normal focus:outline-none focus:border-primary"
              />
            </label>
            <div className="block text-xs font-bold text-on-surface">
              Account created
              <p className="mt-1.5 rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2.5 text-sm font-normal text-on-surface-variant">
                {formatDate(user.createdAt)}
              </p>
            </div>
          </div>

          <label className="block text-xs font-bold text-on-surface">
            Biography
            <textarea
              name="bio"
              value={draft.bio}
              onChange={handleProfileChange}
              maxLength={500}
              rows={4}
              className="mt-1.5 w-full rounded-xl border border-outline-variant bg-background px-3 py-2.5 text-sm font-normal focus:outline-none focus:border-primary"
            />
            <span className="mt-1 block text-right text-[11px] font-normal text-on-surface-variant">{draft.bio.length}/500</span>
          </label>

          <div>
            <LocationSelector
              value={draft.preferredLocation}
              label="Preferred location"
              onSelect={(preferredLocation) => setDraft((current) => ({ ...current, preferredLocation }))}
              onClear={() => setDraft((current) => ({ ...current, preferredLocation: null }))}
              compact
            />
            <p className="mt-1 text-[11px] text-on-surface-variant">Your precise coordinates stay private and are only used for nearby equipment search.</p>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 border-t border-outline-variant pt-5">
            <div className="rounded-2xl bg-primary-soft p-4">
              <p className="text-xs text-on-surface-variant">Average rating</p>
              <p className="mt-1 text-lg font-bold text-on-primary-soft">
                {user.rating > 0 ? `${Number(user.rating).toFixed(1)} / 5` : 'New member'}
              </p>
            </div>
            <div className="rounded-2xl bg-primary-soft p-4">
              <p className="text-xs text-on-surface-variant">Reviews</p>
              <p className="mt-1 text-lg font-bold text-on-primary-soft">{user.reviewsCount || 0}</p>
            </div>
            <div className="rounded-2xl bg-primary-soft p-4">
              <p className="text-xs text-on-surface-variant">Completed rentals</p>
              <p className="mt-1 text-lg font-bold text-on-primary-soft">
                {rentalsLoading ? 'Loading...' : rentalsError ? 'Unavailable' : completedRentals}
              </p>
              {rentalsError && <p role="alert" className="mt-1 text-[11px] text-on-error-container">{rentalsError}</p>}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-xs text-on-surface-variant">Trust tier: <strong className="text-on-surface">{user.trustTier || 'Community Member'}</strong></p>
            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2.5 rounded-full bg-primary hover:bg-primary text-on-primary text-xs font-bold disabled:opacity-60"
            >
              {savingProfile ? 'Saving profile...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </section>

      <section className="bg-surface-bright rounded-3xl p-6 border border-outline-variant shadow-xs">
        <h2 className="mb-4 text-lg font-display font-bold text-on-primary-soft">Reviews about you</h2>
        <ReviewList
          reviews={reviewData?.reviews || []}
          summary={reviewData?.summary}
          currentUserId={user._id}
          loading={reviewsLoading}
          error={reviewsError}
        />
      </section>

      <section className="bg-surface-bright rounded-3xl p-6 border border-outline-variant shadow-xs">
        <h2 className="text-lg font-display font-bold text-on-primary-soft">Change password</h2>
        <p className="mt-1 mb-4 text-xs text-on-surface-variant">Changing your password signs you out on all active sessions.</p>
        {passwordError && (
          <p role="alert" className="mb-4 p-3 rounded-xl bg-error-container text-on-error-container text-sm">{passwordError}</p>
        )}

        <form onSubmit={handleChangePassword} className="space-y-4">
          {[
            ['current-password', 'Current password', currentPassword, setCurrentPassword, 'current-password'],
            ['new-password', 'New password', newPassword, setNewPassword, 'new-password'],
            ['confirm-new-password', 'Confirm new password', confirmNewPassword, setConfirmNewPassword, 'new-password']
          ].map(([id, label, value, setter, autoComplete]) => (
            <label key={id} htmlFor={id} className="block max-w-xl text-xs font-bold text-on-surface">
              {label}
              <input
                id={id}
                type={showPasswords ? 'text' : 'password'}
                value={value}
                onChange={(event) => setter(event.target.value)}
                autoComplete={autoComplete}
                minLength={id === 'current-password' ? undefined : 6}
                required
                className="mt-1.5 w-full rounded-xl border border-outline-variant bg-background px-3 py-2.5 text-sm font-normal focus:outline-none focus:border-primary"
              />
            </label>
          ))}
          <label className="inline-flex items-center gap-2 text-xs text-on-surface-variant">
            <input type="checkbox" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)} />
            Show passwords
          </label>
          <p className="text-[11px] text-on-surface-variant">Use at least 6 characters. You will need to sign in again after changing it.</p>
          <button
            type="submit"
            disabled={changingPassword}
            className="block px-5 py-2.5 rounded-full border border-primary text-primary hover:bg-primary-soft text-xs font-bold disabled:opacity-60"
          >
            {changingPassword ? 'Changing password...' : 'Change Password'}
          </button>
        </form>
      </section>

      <div className="text-center text-xs text-on-surface-variant">
        <Link to="/" className="text-primary font-semibold hover:underline">Back to BorrowHub</Link>
      </div>
    </main>
  );
}
