import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TranscriptDownloadButtons } from './TranscriptDownloadButtons';

describe('TranscriptDownloadButtons', () => {
  it('only renders formats explicitly provided as available', () => {
    render(
      <TranscriptDownloadButtons
        downloads={{ pdf: { status: 'available', onDownload: vi.fn().mockResolvedValue(undefined) } }}
      />,
    );

    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Download DOCX' })).not.toBeInTheDocument();
  });

  it('keeps explicitly unavailable formats disabled and explains why', () => {
    render(
      <TranscriptDownloadButtons
        downloads={{ docx: { status: 'unavailable', reason: 'DOCX export is not supported yet.' } }}
      />,
    );

    expect(screen.getByRole('button', { name: 'Download DOCX' })).toBeDisabled();
    expect(screen.getByText('DOCX export is not supported yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download PDF' })).not.toBeInTheDocument();
  });

  it('shows loading and success feedback and prevents duplicate requests', async () => {
    let resolveDownload: (() => void) | undefined;
    const onDownload = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDownload = resolve;
        }),
    );
    render(
      <TranscriptDownloadButtons
        downloads={{ pdf: { status: 'available', onDownload } }}
      />,
    );

    const button = screen.getByRole('button', { name: 'Download PDF' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(onDownload).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Downloading PDF…' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Preparing PDF transcript');

    resolveDownload?.();
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('PDF transcript downloaded.');
    });
  });

  it('reports callback errors accessibly', async () => {
    render(
      <TranscriptDownloadButtons
        downloads={{
          docx: {
            status: 'available',
            onDownload: vi.fn().mockRejectedValue(new Error('Permission denied.')),
          },
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Download DOCX' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Permission denied.');
  });

  it('explains unavailable downloads without displaying unsupported format buttons', () => {
    render(<TranscriptDownloadButtons />);

    expect(screen.queryByRole('button', { name: 'Download PDF' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download DOCX' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Transcript downloads are unavailable until protected download support is connected.',
    );
  });
});
