import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const SKIP = new Set(['node_modules', 'dist', 'data', 'coverage', '.git']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return [full];
  });
}

describe('repository secrets', () => {
  it('does not contain credentials, tokens, or a filled-in API key', () => {
    const patterns = [
      /gh[pousr]_[A-Za-z0-9_]{20,}/,
      /github_pat_[A-Za-z0-9_]{20,}/,
      /AKIA[0-9A-Z]{16}/,
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
      /Govee-API-Key['"]?\s*[:=]\s*['"][A-Za-z0-9-]{8,}['"]/,
      /^GOVEE_API_KEY=.+/m,
      new RegExp(['x-access-token:', '[^@\\s]+@'].join('')),
    ];
    const hits: string[] = [];
    for (const file of files(ROOT)) {
      const text = readFileSync(file, 'utf8');
      for (const pattern of patterns) {
        if (pattern.test(text)) hits.push(`${path.relative(ROOT, file)} matches ${pattern}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
