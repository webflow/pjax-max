import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as named from '../src/pjax-max.js';
import * as diagnostics from '../src/debug.js';
import * as merging from '../src/head.js';

const { Core, Renderer, Transition } = named;
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const declared = read('../src/pjax-max.d.ts');

const classBlock = name => declared.match(new RegExp(`export class ${name}\\b[\\s\\S]*?\\n}\\n`))[0];

const members = (Class, instance) => [
  ...Object.getOwnPropertyNames(Class.prototype).filter(name => name !== 'constructor'),
  ...Object.keys(instance)
];

afterEach(() => vi.restoreAllMocks());

describe('the declarations', () => {
  test.each([
    ['Core', () => members(Core, new Core())],
    ['Renderer', () => members(Renderer, new Renderer({}))],
    ['Transition', () => members(Transition, new Transition(null, 'default'))]
  ])('declare every public member of %s', (name, list) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const block = classBlock(name);

    for (const member of list()) expect(block, `${name}.${member}`).toMatch(new RegExp(`\\b${member}\\b`));
  });

  test('declare what the modules export', () => {
    expect(Object.keys(named).sort()).toEqual(['Core', 'Renderer', 'Transition']);

    for (const name of Object.keys(named)) expect(declared).toContain(`export class ${name}`);

    expect(declared).not.toContain('export default');

    expect(Object.keys(diagnostics).sort()).toEqual(['createDebug', 'debug']);
    expect(read('../src/debug.d.ts')).toContain('export const debug');
    expect(read('../src/debug.d.ts')).toContain('export function createDebug');

    expect(Object.keys(merging).sort()).toEqual(['createHead', 'head']);
    expect(read('../src/head.d.ts')).toContain('export const head');
    expect(read('../src/head.d.ts')).toContain('export function createHead');
  });

  test.each([
    ['pjax-max', 'd.ts'],
    ['pjax-max', 'd.cts'],
    ['debug', 'd.ts'],
    ['debug', 'd.cts'],
    ['head', 'd.ts'],
    ['head', 'd.cts']
  ])('are in dist as %s.%s, as written in src', (name, ext) => {
    expect(read(`../dist/${name}.${ext}`), 'run `npm run build`').toBe(read(`../src/${name}.d.ts`));
  });
});
