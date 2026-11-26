export type ConversationMode = 'personal-two-way' | 'large-audience';

interface ConversationModeSelectorProps {
  value: ConversationMode;
  onChange: (mode: ConversationMode) => void;
  disabled?: boolean;
}

const modes: { value: ConversationMode; title: string; description: string }[] = [
  {
    value: 'personal-two-way',
    title: 'Personal Two-Way Conversation',
    description: 'A focused conversation between two people, with translation in both directions.',
  },
  {
    value: 'large-audience',
    title: 'Large Audience Session',
    description: 'One speaker addresses a larger audience, with attendees listening in different languages.',
  },
];

export function ConversationModeSelector({
  value,
  onChange,
  disabled = false,
}: ConversationModeSelectorProps) {
  return (
    <fieldset className="conversation-mode-selector" disabled={disabled}>
      <legend className="field__label">Conversation mode</legend>
      <div className="conversation-mode-options">
        {modes.map((mode) => (
          <label
            className={`conversation-mode-option${value === mode.value ? ' conversation-mode-option--selected' : ''}`}
            htmlFor={`conversation-mode-${mode.value}`}
            key={mode.value}
          >
            <input
              checked={value === mode.value}
              id={`conversation-mode-${mode.value}`}
              name="conversation-mode"
              onChange={() => onChange(mode.value)}
              type="radio"
              value={mode.value}
            />
            <span className="conversation-mode-option__content">
              <strong>{mode.title}</strong>
              <span>{mode.description}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="conversation-mode-note">
        This choice is saved in the form only. Mode-specific session behavior is not yet available.
      </p>
    </fieldset>
  );
}
