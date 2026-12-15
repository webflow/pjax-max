import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import * as timings from '../skills/pjax-max/recipes/timings.js';

// The guide an agent reads has to stay true: its links resolve, its numbers
// are the recipes' numbers, and what the diagnostics and the prompts point
// at is there.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const skill = join(root, 'skills', 'pjax-max');
const read = (...path) => readFileSync(join(...path), 'utf8');
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));

const pkg = JSON.parse(read(root, 'package.json'));
const main = read(skill, 'SKILL.md');
const [, frontmatter, body] = main.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
const field = name => frontmatter.match(new RegExp(`^\\s*${name}: (.*)$`, 'm'))?.[1].replace(/^"|"$/g, '');

const markdown = ['SKILL.md', ...['references', 'recipes'].flatMap(dir => readdirSync(join(skill, dir)).filter(file => file.endsWith('.md')).map(file => join(dir, file)))];

const slug = heading => heading.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');
const anchors = text => [...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) => slug(heading));

describe('SKILL.md', () => {
  test('has the frontmatter the Agent Skills spec asks for', () => {
    expect(field('name')).toBe('pjax-max');
    expect(field('name')).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(field('description').length).toBeGreaterThan(0);
    expect(field('description').length).toBeLessThanOrEqual(1024);
  });

  test('names the version of the library it was written for', () => {
    expect(field('library')).toBe(pkg.name);
    expect(field('library-version')).toBe(pkg.version);
  });

  test('stays short enough to be read whole', () => {
    expect(body.split('\n').length).toBeLessThan(500);
  });

  test('ships in the package', () => {
    expect(pkg.files).toContain('skills');
  });
});

describe.each(markdown)('%s', file => {
  const text = read(skill, file);
  const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map(([, href]) => href).filter(href => !/^[a-z]+:/.test(href));

  test('links to files and sections that exist', () => {
    for (const href of links) {
      const [path, anchor] = href.split('#');
      const target = path ? resolve(skill, dirname(file), path) : join(skill, file);

      expect(existsSync(target), `${file} links to ${href}`).toBe(true);
      if (anchor) expect(anchors(readFileSync(target, 'utf8')), `${file} links to ${href}`).toContain(anchor);
    }
  });
});

describe('the numbers in the guide', () => {
  const { mask, slide, overlap, morph, entrance, headline } = timings;
  const percent = fraction => `${Math.round(fraction * 1000) / 10}%`;

  test.each([
    ['recipes/index.md', [`${mask.out.duration} s, \`${mask.out.ease}\``, `${slide.to.duration} s (\`${slide.ease}\`)`, `pushed ${-slide.from.xPercent}%`, `${slide.veil.duration} s (\`${slide.veil.ease}\`)`, `${percent(slide.doneAt)} of the way in (${percent(slide.back.doneAt)} going back)`, `a card ${overlap.grow.from} of its size (${overlap.open.duration} s, \`${overlap.open.ease}\`)`, `${percent(overlap.doneAt)} of the way in, and a rule`, `fades (${morph.fade.duration} s, \`${morph.fade.ease}\`)`, `box (${morph.fly.duration} s, \`${morph.fly.ease}\`)`, `${percent(morph.doneAt)} of the way in, round it`]],
    ['references/taste.md', [`${mask.out.duration} s, \`${mask.out.ease}\``, `${slide.to.duration} s, \`${slide.ease}\``, `displaces: ${slide.from.duration} s`, `${slide.veil.duration} s, \`${slide.veil.ease}\`, from the start of the slide`, `${entrance.duration} s, \`${entrance.ease}\`, rising ${entrance.y} px, fading in over ${entrance.fade.duration} s, \`${entrance.fade.ease}\`, ${entrance.stagger} s apart`, `${slide.doneAt} of the way for Slide (${slide.back.doneAt} going back, from the left), ${overlap.doneAt} for Overlap`, `${morph.doneAt} for Morph`, `fading from ${percent(morph.edge.at)} of the way through the flight, \`${morph.edge.ease}\`, gone ${morph.edge.by * 100}% of the way`, `rises in from ${percent(overlap.doneAt)} of the way, as the card grows`, `\`${overlap.edge.ease}\`, whole ${percent(overlap.edge.by)} of the way through the grow`, `${-headline.from.yPercent}% of its height above its line, ${headline.from.z} px in front of the page and ${headline.x} px across, turned ${headline.from.rotationX}° on an axis near its foot, over ${headline.drop.duration} s, \`${headline.drop.ease ?? headline.ease}\`, in a perspective of ${headline.perspective} px`, `fading in from ${headline.fade.at} s over ${headline.fade.duration} s, \`${headline.fade.ease}\``, `${headline.stagger} s apart along a line, and each line ${headline.lineStagger} s after the one above`]],
    ['references/brief-to-spec.md', [`${mask.out.duration}s ${mask.out.ease}`, `${slide.to.duration}s ${slide.ease}`, `${-slide.from.xPercent}% the other way`, `${percent(slide.doneAt)} of the way in (${percent(slide.back.doneAt)} back)`]]
  ])('%s quotes what timings.js says', (file, quoted) => {
    const text = read(skill, file);

    for (const phrase of quoted) expect(text, `${file} should say "${phrase}"`).toContain(phrase);
  });
});

describe('what points into the guide', () => {
  test('every section the diagnostics name is a heading in verify.md', () => {
    const source = read(root, 'src', 'debug.js');
    const guide = source.match(/const GUIDE = '(.+)';/)[1];
    const sections = [...source.matchAll(/^const (?:IGNORED|MARKUP|STALLED|RELOADS|OLD_VIEW|TWO) = '(.+)';$/gm)].map(([, title]) => title.replace(/\\'/g, '\''));

    expect(sections).toHaveLength(6);
    expect(existsSync(join(root, guide))).toBe(true);

    const headings = [...read(root, guide).matchAll(/^### (.+)$/gm)].map(([, heading]) => heading);

    for (const section of sections) expect(headings).toContain(section);
  });

  test('every file a prompt names is in the package', () => {
    const { prompts } = JSON.parse(read(skill, 'assets', 'prompts.json'));

    expect(new Set(prompts.map(prompt => prompt.id)).size).toBe(prompts.length);

    for (const { id, text, proven } of prompts) {
      expect(text.length, id).toBeGreaterThan(0);
      expect(proven === null || /^\d{4}-\d{2}-\d{2}$/.test(proven), `${id}.proven`).toBe(true);

      for (const [, path] of text.matchAll(/node_modules\/@webflow\/pjax-max\/([\w./-]*\w)/g)) {
        expect(existsSync(join(root, path)), `${id} names ${path}`).toBe(true);
      }
    }
  });

  test('every prompt run in evals/ is a shipped prompt, word for word around what the person fills in', () => {
    const { prompts } = JSON.parse(read(skill, 'assets', 'prompts.json'));
    const { evals } = JSON.parse(read(root, 'evals', 'evals.json'));

    for (const run of evals) {
      const shipped = prompts.find(prompt => prompt.id === run.prompt_id);

      expect(shipped, `${run.name} runs a prompt that ships`).toBeDefined();

      // The text between the [brackets] a person replaces, in order.
      let from = 0;

      for (const part of shipped.text.split(/\[[^\]]*\]/)) {
        const at = run.prompt.indexOf(part, from);

        expect(at, `${run.name}: "${part.slice(0, 60)}…"`).toBeGreaterThanOrEqual(from);
        from = at + part.length;
      }
    }
  });

  test('the README shows prompts word for word, and its examples use the recipes\' numbers', () => {
    const readme = read(root, 'README.md');
    const { prompts } = JSON.parse(read(skill, 'assets', 'prompts.json'));
    const shown = [...readme.matchAll(/^> (.+)$/gm)].map(([, text]) => text);
    const { mask, slide, headline } = timings;

    expect(shown.length).toBeGreaterThan(0);

    for (const text of shown) expect(prompts.filter(prompt => prompt.proven).map(prompt => prompt.text), 'a proven prompt in the README').toContain(text);

    for (const phrase of [
      `duration: ${mask.out.duration}, ease: '${mask.out.ease}'`,
      `{ xPercent: 0, duration: ${slide.to.duration} }`,
      `{ xPercent: ${slide.from.xPercent} * d, duration: ${slide.from.duration} }`,
      `ease: '${slide.ease}'`,
      `${slide.doneAt * 100}% of the way through \`in\` (${slide.back.doneAt * 100}% going back)`,
      `{ x: ${headline.x} * d }`,
      `each: ${headline.stagger}`
    ]) expect(readme, `the README should say "${phrase}"`).toContain(phrase);
  });

  test('the README shows the AGENTS.md snippet word for word, and every file it names is in the package', () => {
    const snippet = read(skill, 'assets', 'agents-snippet.md');
    const blocks = [...read(root, 'README.md').matchAll(/```md\n([\s\S]*?)```/g)].map(([, block]) => block);

    expect(snippet).toMatch(/^<!-- BEGIN:pjax-max-agent-rules -->\n[\s\S]+\n<!-- END:pjax-max-agent-rules -->\n$/);
    expect(blocks).toContain(snippet);

    // A path from the package's root, or else from the guide's.
    const paths = [...snippet.matchAll(/`([\w@./-]+\.\w+)`/g)].map(([, path]) => path);

    expect(paths).toContain('node_modules/@webflow/pjax-max/skills/pjax-max/SKILL.md');

    for (const path of paths) {
      const file = path.startsWith('node_modules/@webflow/pjax-max/') ? join(root, path.slice('node_modules/@webflow/pjax-max/'.length)) : join(skill, path);

      expect(existsSync(file), `the snippet names ${path}`).toBe(true);
    }
  });

  test('the README\'s TypeScript example is the one the type test compiles', () => {
    const [, example] = read(root, 'README.md').match(/```ts\n([\s\S]*?)```/);

    expect(example.replace('\'@webflow/pjax-max\'','\'../../src/pjax-max.js\'')).toBe(read(root, 'test', 'types', 'readme.ts'));
  });

  test('every recipe the catalog links to is a file, and imports only what ships beside it', () => {
    const recipes = [...read(skill, 'recipes', 'index.md').matchAll(/\]\((\w+\.js)\)/g)].map(([, file]) => file);

    expect(recipes).toEqual(expect.arrayContaining(['mask.js', 'slide.js', 'instant.js', 'overlap.js', 'morph.js']));

    for (const file of new Set(recipes)) {
      for (const [, from] of read(skill, 'recipes', file).matchAll(/from '([^']+)'/g)) {
        if (from.startsWith('.')) expect(existsSync(join(skill, 'recipes', from)), `${file} imports ${from}`).toBe(true);
        else expect(['@webflow/pjax-max', 'gsap'], `${file} imports ${from}`).toContain(from);
      }
    }
  });

  test('every layer a recipe makes has its rule in page.css', () => {
    const css = read(skill, 'recipes', 'page.css');
    const made = readdirSync(join(skill, 'recipes'))
      .filter(file => file.endsWith('.js'))
      .flatMap(file => [...read(skill, 'recipes', file).matchAll(/className = '([\w-]+)'/g)].map(([, name]) => name));

    expect(made).toEqual(expect.arrayContaining(['slide-veil', 'overlap-blur', 'overlap-edge', 'morph-wash', 'morph-edge']));

    for (const name of made) expect(css, `page.css should style .${name}`).toMatch(new RegExp(`^\\.${name} \\{`, 'm'));
  });
});

describe('the packages it names', () => {
  // npm has the family's packages under @webflow/ only, and anyone can publish
  // the short names: an agent sent to one could install someone else's.
  const short = '(?:pjax-max|scrubreel|runway-scroll|viewlines|gridstone)';
  const unscoped = new RegExp([
    `\\b(?:from|import|require)\\s*\\(?\\s*['"\`]${short}(?=['"\`/])`,
    `\\b(?:npm|pnpm|yarn|bun) (?:i|install|add)\\b[^\\n\`;,]*?\\s${short}(?![\\w/-])`,
    `(?:unpkg\\.com|jsdelivr\\.net/npm|esm\\.sh|node_modules)/${short}(?![\\w-])`,
    `(?<![\\w/@.-])${short}/\\w+`
  ].join('|'), 'g');

  test.each([join(root, 'README.md'), join(root, 'AGENTS.md'), ...files(join(root, 'src')), ...files(skill)].map(file => [file.slice(root.length + 1), file]))('%s names them under their scope', (_, file) => {
    expect(readFileSync(file, 'utf8').match(unscoped)).toBeNull();
  });
});

describe('the GSAP it is written for', () => {
  // GSAP 3, and only it: nothing an agent reads here names another GSAP, or
  // a prerelease.
  test.each([join(root, 'README.md'), join(root, 'AGENTS.md'), ...files(skill)].map(file => [file.slice(root.length + 1), file]))('%s names no GSAP but GSAP 3', (_, file) => {
    const text = readFileSync(file, 'utf8');

    for (const [named, major] of text.matchAll(/\bgsap(?:@[~^]?|\s*v?)(\d+)/gi)) expect(major, named).toBe('3');
    expect(text).not.toMatch(/\b\d+\.\d+\.\d+-[0-9a-z]/i);
  });
});

describe('the check script', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    delete window.__pjaxMaxCheck;
  });

  test('says how to run it when given no page', () => {
    const run = spawnSync(process.execPath, [join(skill, 'scripts', 'check.mjs')], { encoding: 'utf8' });

    expect(run.status).toBe(2);
    expect(run.stderr).toContain('Usage: check.mjs <url');
  });

  test('its recorder reports the page at rest, and what a transition left on the view', () => {
    document.body.innerHTML = '<main data-router-wrapper><article data-router-view="home" style="transform: translate(10px, 0)"><h1 data-entrance>Home</h1></article></main>';
    // As check.mjs injects it: evaluated in the page, before anything else.
    new Function(read(skill, 'scripts', 'recorder.js'))();

    const check = window.__pjaxMaxCheck;
    const view = document.querySelector('[data-router-view]');

    expect(check.atRest()).toMatchObject({ views: 1, slug: 'home', blocked: false, leftOnView: true });

    view.removeAttribute('style');
    expect(check.atRest().leftOnView).toBe(false);
    expect(check.settled(0)).toBe(true);
  });

  test('its recorder does not call a page settled while two views share it, or while clicks are blocked', () => {
    document.body.innerHTML = '<main data-router-wrapper><article data-router-view="home"></article><article data-router-view="about"></article></main><div data-pjax-mask style="pointer-events: auto"></div>';
    new Function(read(skill, 'scripts', 'recorder.js'))();

    const check = window.__pjaxMaxCheck;

    expect(check.settled(0)).toBe(false);
    expect(check.atRest()).toMatchObject({ views: 2, slug: 'about', blocked: true });

    document.querySelector('[data-router-view]').remove();
    expect(check.settled(0)).toBe(false);

    document.querySelector('[data-pjax-mask]').style.pointerEvents = 'none';
    expect(check.settled(0)).toBe(true);
  });
});
