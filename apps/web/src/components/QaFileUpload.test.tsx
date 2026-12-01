import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QaFileUpload } from './QaFileUpload';

function chooseFile(file: File) {
  fireEvent.change(screen.getByLabelText('Select a Q&A file'), {
    target: { files: [file] },
  });
}

describe('QaFileUpload', () => {
  it('shows selected file name and size and supports removal', () => {
    render(<QaFileUpload canUpload onUpload={vi.fn().mockResolvedValue(undefined)} />);
    const file = new File(['some notes'], 'questions.txt', { type: 'text/plain' });

    chooseFile(file);

    expect(screen.getByText('questions.txt')).toBeInTheDocument();
    expect(screen.getByText(`Size: ${file.size} B`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove file' }));
    expect(screen.queryByText('questions.txt')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeDisabled();
  });

  it('rejects file types outside the supplied restrictions', () => {
    render(
      <QaFileUpload
        canUpload
        onUpload={vi.fn().mockResolvedValue(undefined)}
        restrictions={{ acceptedTypes: ['application/pdf', '.docx'] }}
      />,
    );
    chooseFile(new File(['notes'], 'questions.txt', { type: 'text/plain' }));

    expect(screen.getByRole('alert')).toHaveTextContent('This file type is not allowed.');
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeDisabled();
  });

  it('rejects files exceeding the supplied size limit', () => {
    render(
      <QaFileUpload
        canUpload
        onUpload={vi.fn().mockResolvedValue(undefined)}
        restrictions={{ maxFileSizeBytes: 4 }}
      />,
    );
    chooseFile(new File(['12345'], 'questions.txt', { type: 'text/plain' }));

    expect(screen.getByRole('alert')).toHaveTextContent('File exceeds the 4 B size limit.');
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeDisabled();
  });

  it('shows unavailable state and disables picker and upload without authorization', () => {
    render(
      <QaFileUpload
        canUpload={false}
        unavailableReason="Organizer upload is not enabled for this session."
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      'Organizer upload is not enabled for this session.',
    );
    expect(screen.getByLabelText('Select a Q&A file')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeDisabled();
  });

  it('reports upload failures accessibly', async () => {
    const onUpload = vi.fn().mockRejectedValue(new Error('Upload was rejected.'));
    render(<QaFileUpload canUpload onUpload={onUpload} />);
    chooseFile(new File(['notes'], 'questions.txt', { type: 'text/plain' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload file' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Upload was rejected.');
    expect(onUpload).toHaveBeenCalledOnce();
  });

  it('reports callback progress and success without duplicate submissions', async () => {
    let resolveUpload: (() => void) | undefined;
    const onUpload = vi.fn(
      (_file: File, reportProgress: (percentage: number) => void) =>
        new Promise<void>((resolve) => {
          resolveUpload = resolve;
          reportProgress(35);
        }),
    );
    render(<QaFileUpload canUpload onUpload={onUpload} />);
    chooseFile(new File(['notes'], 'questions.txt', { type: 'text/plain' }));

    const uploadButton = screen.getByRole('button', { name: 'Upload file' });
    fireEvent.click(uploadButton);
    fireEvent.click(uploadButton);

    expect(onUpload).toHaveBeenCalledOnce();
    expect(screen.getByRole('progressbar', { name: 'Q&A file upload progress' })).toHaveAttribute('value', '35');
    expect(screen.getByRole('status')).toHaveTextContent('Uploading: 35%');

    resolveUpload?.();
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('File uploaded successfully.');
    });
  });
});
