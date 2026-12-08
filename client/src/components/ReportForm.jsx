import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

export default function ReportForm({ targetType, targetId }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  if (!user || !targetId || String(targetId) === String(user._id)) return null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api.submitReport({ targetType, targetId, reason, description });
      setReason('');
      setDescription('');
      setOpen(false);
      setSuccess('Your report was submitted to the moderation team.');
    } catch (err) {
      setError(err.message || 'Could not submit your report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
          setError('');
        }}
        className="text-[11px] font-semibold text-[#717975] underline hover:text-[#93000a]"
      >
        {open ? 'Close report form' : success ? 'Report submitted' : 'Report'}
      </button>
      {success && <p role="status" className="mt-1 text-[11px] text-[#006c48]">{success}</p>}
      {open && (
        <form onSubmit={handleSubmit} className="mt-2 space-y-2 rounded-xl border border-[#dbe5dc] bg-white p-3">
          <label className="block text-[11px] font-semibold text-[#414845]">
            Reason
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              maxLength={120}
              className="mt-1 w-full rounded-lg border border-[#c0c8c4] px-2 py-1.5 text-xs"
            />
          </label>
          <label className="block text-[11px] font-semibold text-[#414845]">
            Details
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              required
              maxLength={2000}
              rows={3}
              className="mt-1 w-full rounded-lg border border-[#c0c8c4] px-2 py-1.5 text-xs"
            />
          </label>
          {error && <p role="alert" className="text-[11px] text-[#93000a]">{error}</p>}
          <button
            type="submit"
            disabled={busy || !reason.trim() || !description.trim()}
            className="rounded-full bg-[#ba1a1a] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
          >
            {busy ? 'Submitting...' : 'Submit report'}
          </button>
        </form>
      )}
    </div>
  );
}
