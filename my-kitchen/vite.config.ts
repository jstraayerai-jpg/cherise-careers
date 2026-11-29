import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Writes dist/sw.js from sw/sw.js after the build, filling in the list of
 * files to keep for offline use. Every deploy gets a new cache name, so the
 * installed app picks up new recipes the next time it is opened online.
 */
function serviceWorker(): Plugin {
  return {
    name: 'my-kitchen-service-worker',
    apply: 'build',
    closeBundle() {
      const dist = resolve(import.meta.dirname, 'dist');
      const walk = (dir: string): string[] =>
        readdirSync(dir).flatMap((name) => {
          const path = join(dir, name);
          return statSync(path).isDirectory() ? walk(path) : [path];
        });
      const skip = new Set(['sw.js', 'robots.txt']);
      const files = walk(dist)
        .map((path) => relative(dist, path).split('\\').join('/'))
        .filter((file) => !skip.has(file) && !file.endsWith('.gitkeep'))
        .sort();
      const hash = createHash('sha256');
      for (const file of files) hash.update(file).update(readFileSync(join(dist, file)));
      const template = readFileSync(resolve(import.meta.dirname, 'sw/sw.js'), 'utf8');
      writeFileSync(
        join(dist, 'sw.js'),
        template
          .replace('__VERSION__', hash.digest('hex').slice(0, 12))
          .replace('"__FILES__"', JSON.stringify(files)),
      );
    },
  };
}

export default defineConfig({
  // Relative paths, so the app works from any folder on any static host.
  base: './',
  plugins: [react(), serviceWorker()],
  test: { environment: 'node' },
});
