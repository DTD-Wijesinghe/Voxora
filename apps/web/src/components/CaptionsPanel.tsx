import type { Caption } from '../types';

interface CaptionsPanelProps {
  captions: Caption[];
}

function uniqueCaptions(captions: Caption[]): Caption[] {
  const captionsById = new Map<string, { caption: Caption; index: number }>();
  const captionsWithoutId: { caption: Caption; index: number }[] = [];

  captions.forEach((caption, index) => {
    if (!caption.id) {
      captionsWithoutId.push({ caption, index });
      return;
    }

    const previous = captionsById.get(caption.id);
    if (!previous || caption.occurredAt >= previous.caption.occurredAt) {
      captionsById.set(caption.id, { caption, index });
    }
  });

  return [...captionsById.values(), ...captionsWithoutId]
    .sort((a, b) => b.caption.occurredAt - a.caption.occurredAt || b.index - a.index)
    .map(({ caption }) => caption);
}

function CaptionLine({
  label,
  language,
  text,
}: {
  label: string;
  language: string;
  text: string;
}) {
  return (
    <div className="caption-line">
      <div className="caption-line__meta">
        <strong>{label}</strong>
        <span>{language}</span>
      </div>
      <p className="caption-line__text">{text}</p>
    </div>
  );
}

function CompletedCaption({ caption }: { caption: Caption }) {
  if (caption.kind === 'paired') {
    return (
      <article className="caption-entry caption-entry--paired" data-caption-id={caption.id}>
        <div className="caption-entry__speaker">{caption.speakerName}</div>
        <div className="caption-entry__lines">
          <CaptionLine
            label="Original"
            language={caption.original.language}
            text={caption.original.text}
          />
          <CaptionLine
            label="Translation"
            language={caption.translated.language}
            text={caption.translated.text}
          />
        </div>
      </article>
    );
  }

  return (
    <article
      className={`caption-entry caption-entry--${caption.direction}`}
      data-caption-id={caption.id}
    >
      <div className="caption-entry__speaker">{caption.speakerName}</div>
      <CaptionLine
        label={caption.direction === 'source' ? 'Original' : 'Translation'}
        language={caption.language}
        text={caption.text}
      />
    </article>
  );
}

function InterimCaption({ caption }: { caption: Extract<Caption, { kind: 'single' }> }) {
  return (
    <article className="caption-entry caption-entry--interim" data-caption-id={caption.id}>
      <div className="caption-entry__speaker">
        {caption.speakerName}
        <span className="caption-interim-label">Live / Interim</span>
      </div>
      <CaptionLine
        label={caption.direction === 'source' ? 'Original' : 'Translation'}
        language={caption.language}
        text={caption.text}
      />
    </article>
  );
}

export function CaptionsPanel({ captions }: CaptionsPanelProps) {
  const unique = uniqueCaptions(captions);
  const interimCaptions = unique.filter(
    (caption): caption is Extract<Caption, { kind: 'single' }> =>
      caption.kind === 'single' && !caption.final,
  );
  const completedCaptions = unique.filter(
    (caption) => caption.kind === 'paired' || caption.final,
  );

  return (
    <section className="captions-panel" aria-labelledby="captions-title">
      <div className="section-heading">
        <div>
          <span className="eyebrow">Conversation feed</span>
          <h2 id="captions-title">Live captions</h2>
        </div>
        <span className="live-indicator">● LIVE</span>
      </div>
      {interimCaptions.length > 0 && (
        <section className="caption-interim-section" aria-label="Live interim captions">
          <h3>Live / Interim</h3>
          <div className="caption-list" aria-live="polite">
            {interimCaptions.map((caption, index) => (
              <InterimCaption
                caption={caption}
                key={caption.id ? `interim-${caption.id}` : `interim-${index}`}
              />
            ))}
          </div>
        </section>
      )}
      {completedCaptions.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state__icon" aria-hidden="true">✦</span>
          <p>
            {interimCaptions.length > 0
              ? 'Completed sentences will appear here when finalized.'
              : 'Completed original and translated sentences will appear here when the conversation starts.'}
          </p>
        </div>
      ) : (
        <div className="caption-list caption-list--completed" aria-live="polite">
          {completedCaptions.map((caption, index) => (
            <CompletedCaption
              caption={caption}
              key={caption.id ? `completed-${caption.id}` : `completed-${index}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}
