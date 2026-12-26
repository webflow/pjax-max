import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = name => fileURLToPath(new URL(`./src/${name}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@webflow\/pjax-max$/, replacement: src('pjax-max.js') },
      { find: /^@webflow\/pjax-max\/debug$/, replacement: src('debug.js') },
    ],
  },
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.js'],
  },
});
