// @vitest-environment node
import { expect, test } from 'vitest';

test('imports without a DOM, for server-rendered frameworks', async () => {
  const mod = await import('../src/pjax-max.js');

  expect(typeof mod.Core).toBe('function');
  expect(typeof mod.Renderer).toBe('function');
  expect(typeof mod.Transition).toBe('function');
});
