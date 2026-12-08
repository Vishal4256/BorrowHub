import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ReportForm from '../components/ReportForm';
import { api } from '../services/api';

const mocks = vi.hoisted(() => ({ user: null }));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mocks.user })
}));

describe('ReportForm', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.user = { _id: 'borrower-1' };
  });

  it('submits a report and confirms success', async () => {
    vi.spyOn(api, 'submitReport').mockResolvedValue({ success: true });
    render(<ReportForm targetType="equipment" targetId="equipment-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Unsafe listing' } });
    fireEvent.change(screen.getByLabelText('Details'), { target: { value: 'The listing description is misleading.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));

    await waitFor(() => {
      expect(api.submitReport).toHaveBeenCalledWith({
        targetType: 'equipment',
        targetId: 'equipment-1',
        reason: 'Unsafe listing',
        description: 'The listing description is misleading.'
      });
      expect(screen.getByRole('status')).toHaveTextContent('Your report was submitted');
    });
  });

  it('does not render a report action for an anonymous visitor', () => {
    mocks.user = null;
    render(<ReportForm targetType="equipment" targetId="equipment-1" />);
    expect(screen.queryByRole('button', { name: 'Report' })).not.toBeInTheDocument();
  });
});
