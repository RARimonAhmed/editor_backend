import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { loadEnvConfig } from '../src/config/env.js';

const docker = path.resolve(__dirname, '../../docker');

it('make-env.sh and docker-compose.yml give settings the production server accepts', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'make-env-'));
  try {
    copyFileSync(path.join(docker, 'make-env.sh'), path.join(dir, 'make-env.sh'));
    const make = () => execFileSync('sh', ['make-env.sh', 'api.example.com', 'media.example.com'], { cwd: dir, stdio: 'pipe' });
    make();
    const text = readFileSync(path.join(dir, '.env'), 'utf8');
    expect(make).toThrow(); // never replaces the passwords of a running server
    expect(readFileSync(path.join(dir, '.env'), 'utf8')).toBe(text);

    const file = Object.fromEntries(text.split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    const api = readFileSync(path.join(docker, 'docker-compose.yml'), 'utf8').split(/^  api:/m)[1].split('depends_on:')[0];
    const fixed = Object.fromEntries(
      [...api.matchAll(/^ {6}([A-Z_]+): (.*)$/gm)].map(([, key, value]) => [
        key,
        value.trim().replace(/^"|"$/g, '').replace(/\$\{(\w+)[^}]*\}/g, (_m, name) => file[name] ?? ''),
      ])
    );
    const env = loadEnvConfig({ ...file, ...fixed });
    expect(env.NODE_ENV).toBe('production');
    expect(env.STORAGE_PUBLIC_URL_PREFIX).toBe('https://media.example.com/my-editor-assets');
    expect(env.DATABASE_URL).toContain(file.POSTGRES_PASSWORD);
    expect(env.TRUST_PROXY).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
