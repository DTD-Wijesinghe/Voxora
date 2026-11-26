export type AudioControlStatus =
  | 'enabled'
  | 'muted'
  | 'connecting'
  | 'unavailable'
  | 'error';

export interface AudioControlBinding {
  status: AudioControlStatus;
  onToggle?: () => void;
  disabledReason?: string;
}

interface AudioToggleControlProps {
  kind: 'microphone' | 'speaker';
  control?: AudioControlBinding;
}

const stateLabels: Record<AudioControlStatus, string> = {
  enabled: 'On',
  muted: 'Off',
  connecting: 'Connecting',
  unavailable: 'Unavailable',
  error: 'Error',
};

function ControlIcon({ kind, muted }: { kind: AudioToggleControlProps['kind']; muted: boolean }) {
  return kind === 'microphone' ? (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
      <rect x="9" y="2.5" width="6" height="12" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7" />
      {muted && <path d="m4 4 16 16" />}
    </svg>
  ) : (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
      <path d="M3 9v6h4l5 4V5L7 9H3Z" />
      {!muted && <><path d="M16 9a5 5 0 0 1 0 6M18.5 6.5a8.5 8.5 0 0 1 0 11" /></>}
      {muted && <path d="m16 9 5 6m0-6-5 6" />}
    </svg>
  );
}

export function AudioToggleControl({ kind, control }: AudioToggleControlProps) {
  const status = control?.status === 'connecting' || control?.status === 'error'
    ? control.status
    : control?.onToggle
      ? control.status
      : 'unavailable';
  const actionable = status === 'enabled' || status === 'muted';
  const disabled = !actionable || !control?.onToggle;
  const label = kind === 'microphone' ? 'Microphone' : 'Speaker audio';
  const defaultUnavailableReason = 'Audio connection not available yet.';
  const detail = disabled
    ? control?.disabledReason ?? defaultUnavailableReason
    : `${label} ${stateLabels[status].toLowerCase()}.`;
  const actionName = status === 'enabled' ? 'Turn off' : 'Turn on';

  return (
    <div className={`audio-control audio-control--${status}`}>
      <button
        aria-describedby={`${kind}-audio-control-status`}
        aria-label={disabled ? `${label} ${stateLabels[status].toLowerCase()}` : `${actionName} ${label.toLowerCase()}`}
        aria-pressed={status === 'enabled'}
        className="audio-control__button"
        disabled={disabled}
        onClick={control?.onToggle}
        type="button"
      >
        <ControlIcon kind={kind} muted={status !== 'enabled'} />
        <span>{label}</span>
      </button>
      <span className="audio-control__state" id={`${kind}-audio-control-status`}>
        <span className="audio-control__state-label">{stateLabels[status]}</span>
        <span className="audio-control__detail">{detail}</span>
      </span>
    </div>
  );
}
