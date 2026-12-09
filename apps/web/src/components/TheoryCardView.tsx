import { Lightbulb, Volume2 } from 'lucide-react';
import type { TheoryCard } from '@lenguage/core';
import type { AudioClip } from '../audio/playback.ts';

function renderHighlighted(text: string, highlight?: string) {
  if (!highlight) return text;
  const idx = text.toLowerCase().indexOf(highlight.toLowerCase());
  if (idx < 0) return text;
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + highlight.length);
  const after = text.slice(idx + highlight.length);
  return (
    <>
      {before}
      <mark className="rounded bg-[var(--warm)] px-1 py-0.5 font-extrabold text-[var(--ink)]">
        {match}
      </mark>
      {after}
    </>
  );
}

interface TheoryCardViewProps {
  card: TheoryCard;
  languageId: string;
  bcp47SpeechTag: string;
  onPlayClip: (clip: AudioClip) => void;
}

export function TheoryCardView({
  card,
  languageId,
  bcp47SpeechTag,
  onPlayClip,
}: TheoryCardViewProps) {
  return (
    <article className="flex flex-col gap-3.5 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div>
        {card.badgeEs && (
          <span className="inline-flex rounded-full bg-[var(--warm)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink)]">
            {card.badgeEs}
          </span>
        )}
        <h2 className="font-display mt-1.5 text-xl font-extrabold tracking-tight">
          {card.titleEs}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink)]/85">{card.bodyEs}</p>
      </div>

      {card.pointsEs && card.pointsEs.length > 0 && (
        <dl className="flex flex-col gap-2 rounded-2xl bg-[var(--bg)] p-3.5 text-xs">
          {card.pointsEs.map((pt, i) => (
            <div
              key={i}
              className="grid grid-cols-1 gap-0.5 border-t border-[var(--border)]/70 pt-2 first:border-t-0 first:pt-0 sm:grid-cols-[150px_1fr] sm:gap-3"
            >
              <dt lang={languageId} className="font-bold text-[var(--ink)]">
                {pt.label}
              </dt>
              <dd className="leading-relaxed text-[var(--muted)]">{pt.detailEs}</dd>
            </div>
          ))}
        </dl>
      )}

      {card.examples.length > 0 && (
        <ul className="flex flex-col gap-2">
          {card.examples.map((ex, idx) => (
            <li
              key={idx}
              className="flex items-start gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3"
            >
              <button
                type="button"
                aria-label={`Escuchar ${ex.target}`}
                onClick={() =>
                  onPlayClip(
                    ex.audioUrl
                      ? { url: ex.audioUrl }
                      : { text: ex.target.replace(/\s*·\s*/g, ', '), langTag: bcp47SpeechTag }
                  )
                }
                className="flex h-10 w-10 flex-none items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)] transition active:scale-95"
              >
                <Volume2 className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <p lang={languageId} className="text-base font-bold leading-snug">
                  {renderHighlighted(ex.target, ex.highlight)}
                </p>
                <p className="mt-0.5 text-xs text-[var(--muted)]">{ex.translationEs}</p>
                {(ex.ipa || ex.noteEs) && (
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--muted)]">
                    {ex.ipa && (
                      <span lang="da-fonipa" className="font-ipa text-xs text-[var(--ink)]">
                        {ex.ipa}
                      </span>
                    )}
                    {ex.noteEs && <span>· {ex.noteEs}</span>}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {card.tipEs && (
        <div className="flex items-start gap-2.5 rounded-2xl bg-[var(--warm)]/75 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink)]">
          <Lightbulb className="mt-0.5 h-4 w-4 flex-none text-[var(--strand-output)]" />
          <p>{card.tipEs}</p>
        </div>
      )}
    </article>
  );
}
