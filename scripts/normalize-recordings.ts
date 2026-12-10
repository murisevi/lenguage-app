/**
 * Normalizes WAV recordings in a directory to -16 LUFS (EBU R128 loudnorm)
 * using ffmpeg and writes a clip metadata manifest (`clips-manifest.json`).
 *
 * Usage:
 *   bun run scripts/normalize-recordings.ts <inputDir> <outputDir> \
 *     --speaker <id> --name "<Speaker Name>" [--reserved] [--reviewed] [--license "<license>"] [--dry-run]
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

export interface NormalizedClipManifestEntry {
  file: string;
  sourceFile: string;
  speakerId: string;
  speakerName: string;
  isNative: boolean;
  reservedForTest: boolean;
  reviewed: boolean;
  targetLufs: number;
  license: string;
  sha256?: string;
  bytes?: number;
}

export interface NormalizeOptions {
  inputDir: string;
  outputDir: string;
  speakerId: string;
  speakerName: string;
  reservedForTest: boolean;
  reviewed: boolean;
  license: string;
  dryRun: boolean;
}

export function buildFfmpegArgs(inputPath: string, outputPath: string): string[] {
  return [
    'ffmpeg',
    '-y',
    '-i',
    inputPath,
    '-af',
    'loudnorm=I=-16:TP=-1.5:LRA=11',
    '-ar',
    '44100',
    '-ac',
    '1',
    '-b:a',
    '96k',
    outputPath,
  ];
}

function parseCliArgs(argv: string[]): NormalizeOptions {
  const positional: string[] = [];
  let speakerId = 'native-speaker';
  let speakerName = 'Hablante nativo';
  let reservedForTest = false;
  let reviewed = false;
  let license = 'CC-BY-4.0';
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--speaker' && argv[i + 1]) {
      speakerId = argv[++i]!;
    } else if (arg === '--name' && argv[i + 1]) {
      speakerName = argv[++i]!;
    } else if (arg === '--license' && argv[i + 1]) {
      license = argv[++i]!;
    } else if (arg === '--reserved') {
      reservedForTest = true;
    } else if (arg === '--reviewed') {
      reviewed = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (!arg.startsWith('--')) {
      positional.push(arg);
    }
  }

  if (positional.length < 2) {
    throw new Error(
      'Uso: bun run scripts/normalize-recordings.ts <inputDir> <outputDir> --speaker <id> --name "<Nombre>" [--reserved] [--reviewed] [--dry-run]'
    );
  }

  return {
    inputDir: resolve(positional[0]!),
    outputDir: resolve(positional[1]!),
    speakerId,
    speakerName,
    reservedForTest,
    reviewed,
    license,
    dryRun,
  };
}

export function normalizeDirectory(options: NormalizeOptions): NormalizedClipManifestEntry[] {
  const wavFiles = readdirSync(options.inputDir)
    .filter((name) => extname(name).toLowerCase() === '.wav')
    .sort((a, b) => a.localeCompare(b));

  if (!options.dryRun) {
    mkdirSync(options.outputDir, { recursive: true });
  }

  const entries: NormalizedClipManifestEntry[] = [];
  for (const file of wavFiles) {
    const stem = basename(file, extname(file));
    const outFile = `${options.speakerId}-${stem}.mp3`;
    const inputPath = join(options.inputDir, file);
    const outputPath = join(options.outputDir, outFile);

    let sha256: string | undefined;
    let bytes: number | undefined;

    if (!options.dryRun) {
      const proc = Bun.spawnSync(buildFfmpegArgs(inputPath, outputPath), {
        stdout: 'pipe',
        stderr: 'pipe',
      });
      if (proc.exitCode !== 0) {
        const stderr = new TextDecoder().decode(proc.stderr);
        throw new Error(`ffmpeg falló con ${file}: ${stderr.slice(0, 400)}`);
      }
      const data = readFileSync(outputPath);
      sha256 = createHash('sha256').update(data).digest('hex');
      bytes = data.byteLength;
    }

    entries.push({
      file: outFile,
      sourceFile: file,
      speakerId: options.speakerId,
      speakerName: options.speakerName,
      isNative: true,
      reservedForTest: options.reservedForTest,
      reviewed: options.reviewed,
      targetLufs: -16,
      license: options.license,
      sha256,
      bytes,
    });
  }

  if (!options.dryRun) {
    writeFileSync(
      join(options.outputDir, 'clips-manifest.json'),
      JSON.stringify({ generatedAt: new Date().toISOString(), targetLufs: -16, clips: entries }, null, 2) + '\n',
      'utf8'
    );
  }

  return entries;
}

if (import.meta.main) {
  const options = parseCliArgs(process.argv.slice(2));
  const entries = normalizeDirectory(options);
  console.log(
    `${options.dryRun ? '[dry-run] ' : ''}Normalizados ${entries.length} archivos a -16 LUFS en ${options.outputDir}`
  );
}
