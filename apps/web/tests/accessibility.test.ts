import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

function collectTsxFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...collectTsxFiles(full));
    else if (entry.name.endsWith('.tsx')) result.push(full);
  }
  return result;
}

/**
 * Finds `<button ...>...</button>` blocks whose body contains only a single self-closing icon
 * component (e.g. `<X className="..." />`) and no visible text, and checks that the opening tag
 * declares `aria-label` or `aria-labelledby`.
 */
function findUnlabeledIconButtons(source: string): string[] {
  const violations: string[] = [];
  const buttonRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/g;
  for (const match of source.matchAll(buttonRe)) {
    const attrs = match[1] ?? '';
    const inner = (match[2] ?? '').trim();
    const isIconOnly =
      /^<[A-Z][A-Za-z0-9]*\b[^>]*\/>$/.test(inner) ||
      /^\{[^}]*\?\s*<[A-Z][A-Za-z0-9]*\b[^>]*\/>\s*:\s*<[A-Z][A-Za-z0-9]*\b[^>]*\/>\s*\}$/.test(inner);
    if (!isIconOnly) continue;
    const hasAccessibleName = /\baria-label(?:ledby)?=/.test(attrs);
    if (!hasAccessibleName) {
      violations.push(match[0].slice(0, 140).replace(/\s+/g, ' '));
    }
  }
  return violations;
}

describe('accessibility audit (15.1)', () => {
  test('every icon-only <button> in apps/web/src has an accessible name (aria-label)', () => {
    const srcDir = resolve(import.meta.dir, '../src');
    const files = collectTsxFiles(srcDir);
    expect(files.length).toBeGreaterThan(10);

    const allViolations: { file: string; snippet: string }[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const snippet of findUnlabeledIconButtons(content)) {
        allViolations.push({ file, snippet });
      }
    }
    expect(allViolations).toEqual([]);
  });
});
