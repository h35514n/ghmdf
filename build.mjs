import { build } from 'esbuild';
import { cp, mkdir } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await build({ entryPoints: ['src/index.ts'], outfile: 'dist/content.js', bundle: true, format: 'iife', target: 'chrome120', minify: true });
await build({ entryPoints: ['src/background.ts'], outfile: 'dist/background.js', bundle: true, format: 'iife', target: 'chrome120', minify: true });
await build({ entryPoints: ['src/options.ts'], outfile: 'dist/options.js', bundle: true, format: 'iife', target: 'chrome120', minify: true });
await Promise.all([
  cp('manifest.json', 'dist/manifest.json'),
  cp('src/styles.css', 'dist/styles.css'),
  cp('src/options.html', 'dist/options.html'),
  cp('src/options.css', 'dist/options.css'),
]);
