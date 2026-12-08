import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../services/api';

export default function ResetPasswordPage() {
  const { token } = useParams();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setMessage('');
    if (password.length < 6) {
      setStatus('error');
      setMessage('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setStatus('error');
      setMessage('Passwords do not match.');
      return;
    }
    setStatus('loading');
    try {
      const data = await api.resetPassword(token, password);
      setStatus('success');
      setMessage(data.message);
    } catch (err) {
      setStatus('error');
      setMessage(err.message || 'This reset link is invalid or expired.');
    }
  };

  return (
    <main className="max-w-md mx-auto px-4 py-16">
      <form onSubmit={submit} className="bg-white border border-[#E2EAE5] rounded-2xl p-7 shadow-sm space-y-4">
        <div className="flex items-center gap-3 pb-3 border-b border-[#E2EAE5]">
          <div className="w-10 h-10 rounded-xl bg-[#123C32] text-[#18A874] flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">lock_reset</span>
          </div>
          <h1 className="text-xl font-bold font-display text-[#202B27]">Reset Your Password</h1>
        </div>
        {status === 'success' ? (
          <>
            <p role="status" className="p-3 rounded-xl bg-[#E8F5EE] border border-[#18A874]/30 text-xs text-[#123C32]">{message}</p>
            <Link to="/" className="block w-full py-3 rounded-xl bg-[#123C32] hover:bg-[#18A874] text-white text-xs font-bold text-center transition-colors">Return to Login</Link>
          </>
        ) : (
          <>
            {message && <p role="alert" className="p-3 rounded-xl bg-[#FFF1F0] border border-[#BA1A1A]/25 text-xs text-[#BA1A1A]">{message}</p>}
            <div>
              <label htmlFor="reset-new-password" className="block text-xs font-semibold text-[#202B27] mb-1">New Password</label>
              <div className="relative">
                <input id="reset-new-password" type={showPassword ? 'text' : 'password'} minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-[#D3DFD8] focus:outline-none focus:border-[#18A874] text-xs" required />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-3 top-2.5 text-[#78857F] hover:text-[#202B27] material-symbols-outlined text-[18px] cursor-pointer">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="reset-confirm-password" className="block text-xs font-semibold text-[#202B27] mb-1">Confirm Password</label>
              <input id="reset-confirm-password" type={showPassword ? 'text' : 'password'} minLength={6} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-[#D3DFD8] focus:outline-none focus:border-[#18A874] text-xs" required />
            </div>
            <button type="submit" disabled={status === 'loading'} className="w-full py-3 rounded-xl bg-[#123C32] hover:bg-[#18A874] text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer">
              {status === 'loading' ? 'Resetting...' : 'Reset Password'}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
