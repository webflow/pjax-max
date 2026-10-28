import { copyFileSync } from 'node:fs';
import { defineConfig } from 'tsup';

const shared = {
  format: ['esm', 'cjs', 'iife'],
  outDir: 'dist',
  target: 'es2022',
  platform: 'browser',
  minify: true,
  sourcemap: true,
};

const declarations = name => async () => {
  for (const ext of ['d.ts', 'd.cts']) copyFileSync(`src/${name}.d.ts`, `dist/${name}.${ext}`);
};

export default defineConfig([
  { ...shared, format: ['esm', 'cjs'], entry: ['src/pjax-max.js'], onSuccess: declarations('pjax-max') },
  // The <script> builds' entries set their globals themselves, so they have no export wrappers.
  { ...shared, format: ['iife'], entry: { 'pjax-max': 'src/global.js', head: 'src/head-global.js' } },
  { ...shared, entry: ['src/debug.js'], globalName: 'PjaxMaxDebug', onSuccess: declarations('debug') },
  { ...shared, format: ['esm', 'cjs'], entry: ['src/head.js'], onSuccess: declarations('head') },
]);
