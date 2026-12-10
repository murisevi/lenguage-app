import { collectDanishCourseAudioClips, collectDanishMissionAudioClips, danishPack, danishSpokenText, toDanishNumber } from '../packages/lang-da/src/index.ts';
import { danishA0AudioUrl, danishNodeAudio } from '../packages/lang-da/src/seed/audio.ts';
import { DANISH_NUMBER_DRILL_WORDS } from '../packages/lang-da/src/numbers/listening.ts';

const clips = [
  ...danishPack.seedContents.flatMap((content) =>
    content.sentences.flatMap((sentence) => [
      { url: sentence.audioUrl, text: sentence.text },
      { url: sentence.slowAudioUrl, text: sentence.text, speed: 0.83 },
    ])
  ),
  ...danishPack.nodes.map(danishNodeAudio),
  ...collectDanishCourseAudioClips(),
  ...collectDanishMissionAudioClips(),
  { url: danishPack.firstTask!.audioUrl, text: danishSpokenText(danishPack.firstTask!.text) },
  ...Array.from({ length: 100 }, (_, value) => {
    const number = toDanishNumber(value);
    return { url: number.audioUrl, text: value === 1 ? 'én' : number.word };
  }),
  ...DANISH_NUMBER_DRILL_WORDS.map(({ id, text }) => ({ url: danishA0AudioUrl(`drill-${id}`), text })),
];

const child = Bun.spawn(
  ['uv', 'run', '--python', '3.13', '--with', 'supertonic==1.3.1', '--with',
    'imageio-ffmpeg==0.6.0', 'python', 'scripts/generate-danish-audio.py',
    ...process.argv.slice(2)],
  { stdin: new Blob([JSON.stringify(clips)]), stdout: 'inherit', stderr: 'inherit' }
);
process.exit(await child.exited);
