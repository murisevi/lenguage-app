import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { GroupedSelect, type GroupedSelectGroup } from '../components/GroupedSelect.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { courseVocabulary, matchesVocabulary } from '../state/vocabulary.ts';

export function VocabularyPage() {
  const { pack, projection } = useLearner();
  const groups = useMemo(() => courseVocabulary(pack), [pack]);
  const { unit } = useSearch({ from: '/course/vocabulary' });
  const navigate = useNavigate({ from: '/course/vocabulary' });
  const [query, setQuery] = useState('');
  const audio = useAudioPlayback();
  const selectedUnit = groups.some(group => group.unit.id === unit) ? unit : undefined;
  const unitChoices = useMemo(() => {
    const modules = new Map<string, GroupedSelectGroup>();
    for (const { module, unit, words } of groups) {
      const group = modules.get(module.id) ?? { label: `${module.code} · ${module.titleEs}`, options: [] };
      group.options.push({ value: unit.id, code: unit.code, label: unit.titleEs, count: words.length, done: projection.completedUnitIds.has(unit.id) });
      modules.set(module.id, group);
    }
    const total = new Set(groups.flatMap(group => group.words.map(word => word.id))).size;
    return [{ options: [{ value: '', code: 'Todo', label: 'Todas las unidades', count: total }] }, ...modules.values()];
  }, [groups, projection.completedUnitIds]);
  const results = groups.filter(group => !selectedUnit || group.unit.id === selectedUnit)
    .map(group => ({ ...group, words: group.words.filter(word => matchesVocabulary(word, query)) }))
    .filter(group => group.words.length > 0);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <Link to="/course" className="text-sm font-bold underline">Volver al curso</Link>
        <h1 className="font-display mt-2 text-4xl font-extrabold">Vocabulario</h1>
      </header>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-bold">Buscar en danés o español
          <input type="search" value={query} onChange={event => setQuery(event.target.value)}
            placeholder="Ej. byen o ciudad" className="h-12 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3" />
        </label>
        <GroupedSelect label="Unidad" value={selectedUnit ?? ''} groups={unitChoices}
          onChange={value => void navigate({ search: { unit: value || undefined } })} />
      </div>
      <PlaybackSpeedControl />
      {audio.error && <p role="status">{audio.error}</p>}
      {!results.length && <p role="status">No se han encontrado palabras. Prueba otra búsqueda o elige otra unidad.</p>}
      {results.map(({ unit, words }) => (
        <section key={unit.id}>
          <h2 className="font-display mb-2 text-xl font-bold">{unit.code} · {unit.titleEs}</h2>
          <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4">
            {words.map(word => (
              <li key={word.id} className="flex items-start gap-3 py-3">
                <button type="button" aria-label={`Escuchar ${word.display}`}
                  onClick={() => audio.play([word.audioUrl ? { url: word.audioUrl } : { text: word.display, langTag: pack.bcp47SpeechTag }])}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--strand-fluency)]">
                  <Volume2 className="h-5 w-5" />
                </button>
                <div>
                  <strong lang={pack.id}>{word.display}</strong>
                  <p>{word.glossEs}</p>
                  {word.formsInUnit?.some(form => form.toLowerCase() !== word.display.toLowerCase()) && (
                    <p className="mt-1 text-xs text-[var(--muted)]">En esta unidad · <span lang={pack.id}>{word.formsInUnit.join(' · ')}</span></p>
                  )}
                  {query.trim() && word.surfaceForms?.filter(form => form.toLowerCase() === query.trim().toLowerCase() && !word.formsInUnit?.includes(form) && form !== word.display).map(form => (
                    <p key={form} className="mt-1 text-xs text-[var(--muted)]">Forma de la palabra · <span lang={pack.id}>{form}</span></p>
                  ))}
                  {Object.entries(word.formNotesEs ?? {}).map(([form, note]) => <p key={form} className="mt-1 text-sm">{note}</p>)}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
