// Sets up the projects a prompt run works in, outside the repo so the agent
// can't find the source it's being tested without:
//
//   node evals/prepare.mjs <workspace dir> [iteration]
//
// <workspace>/packages/       the package as `npm pack` makes it, and the same without its guide
// <workspace>/templates/      evals/site with its dependencies installed, once per package, and the
//                             same site with a broken Slide on it (site-with-slide), for the "fix" run
// <workspace>/iteration-N/<eval>/<with_skill|without_skill>/project/   a copy for each run, on its own port

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workspace = resolve(process.argv[2]);
const iteration = `iteration-${process.argv[3] ?? 1}`;
// The baseline is this package without its guide: what an agent has to go
// on when nothing tells it how pjax-max is meant to be used. BASELINE names
// another package to use instead, as npm pack takes one: a tarball, a
// folder, a version on npm.
const BASELINE = process.env.BASELINE;
const { evals } = JSON.parse(readFileSync(join(repo, 'evals', 'evals.json'), 'utf8'));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();
const edit = (file, change) => writeFileSync(file, change(readFileSync(file, 'utf8')));
const swap = (text, from, to) => {
  if (!text.includes(from)) throw new Error(`prepare.mjs: nothing to replace: ${from}`);

  return text.replace(from, to);
};
// The README less its section that hands the package to an agent: from its
// heading to the next one, but not one inside a code block (the AGENTS.md
// lines the section shows have a heading of their own).
const withoutAgentSection = text => {
  const lines = text.split('\n');
  const start = lines.indexOf('## Hand it to an agent');
  let end = start + 1;

  if (start === -1) throw new Error('prepare.mjs: the README has no section that hands the package to an agent');
  for (let fenced = false; end < lines.length && (fenced || !lines[end].startsWith('## ')); end++) {
    if (lines[end].startsWith('```')) fenced = !fenced;
  }

  return [...lines.slice(0, start), ...lines.slice(end)].join('\n');
};

const packages = join(workspace, 'packages');

mkdirSync(packages, { recursive: true });

// The package, exactly as it would be published.
const tarball = join(packages, run('npm', ['pack', '--silent', '--pack-destination', packages], repo).split('\n').at(-1));
const bare = join(packages, 'without-skill.tgz');

// And the baseline: the same package less skills/, and less the README's
// section that hands it to an agent.
if (BASELINE) {
  renameSync(join(packages, run('npm', ['pack', '--silent', '--ignore-scripts', '--pack-destination', packages, BASELINE], repo).split('\n').at(-1)), bare);
} else {
  const before = join(packages, 'before');
  const unpacked = join(before, 'package');

  rmSync(before, { recursive: true, force: true });
  mkdirSync(before);
  execFileSync('tar', ['-xzf', tarball, '-C', before]);
  rmSync(join(unpacked, 'skills'), { recursive: true });
  edit(join(unpacked, 'README.md'), withoutAgentSection);
  renameSync(join(unpacked, run('npm', ['pack', '--silent', '--ignore-scripts'], unpacked).split('\n').at(-1)), bare);
}

const templates = { with_skill: tarball, without_skill: bare };

// The GSAP the recipes are written for, as package.json names it: a range
// on npm, or a tarball by path. Installed with the package, so a run never
// takes npm's latest.
const { devDependencies } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
const gsap = devDependencies.gsap.startsWith('file:') ? resolve(repo, devDependencies.gsap.slice('file:'.length)) : `gsap@${devDependencies.gsap}`;

const recipes = join(repo, 'skills', 'pjax-max', 'recipes');

for (const [config, pkg] of Object.entries(templates)) {
  const dir = join(workspace, 'templates', config);

  rmSync(dir, { recursive: true, force: true });
  rmSync(`${dir}-with-slide`, { recursive: true, force: true });

  cpSync(join(repo, 'evals', 'site'), dir, { recursive: true });
  run('npm', ['install', '--silent', '--no-audit', '--no-fund'], dir);
  run('npm', ['install', '--silent', '--no-audit', '--no-fund', pkg, gsap], dir);

  // The same site with the Slide recipe on it, as the guide has it set up,
  // and its doneAt() taken out of the recipe: the call, its import and the
  // comment that says in() relies on it. Its in half never finishes, and
  // nothing left in the file says why: the diagnostics and the shipped
  // recipe do.
  const broken = `${dir}-with-slide`;
  const transitions = join(broken, 'src', 'transitions');

  // Symlinks are copied as they are: Node otherwise points each node_modules/.bin
  // link back at the directory it was copied from.
  cpSync(dir, broken, { recursive: true, verbatimSymlinks: true });
  cpSync(join(repo, 'evals', 'site-with-slide'), broken, { recursive: true });
  mkdirSync(transitions, { recursive: true });

  for (const file of ['slide.js', 'layers.js', 'timings.js', 'entrance.js']) cpSync(join(recipes, file), join(transitions, file));

  // This site's header has its own background and one color of type.
  edit(join(transitions, 'layers.js'), text => swap(swap(text, "header: '.site-header'", "header: '.header'"), "export const INK = ['--ink', '--rule', '--muted'];", 'export const INK = [];'));
  edit(join(transitions, 'slide.js'), text => [
    ["\n    // The page's entrance starts as it slides home: going back, from the\n    // left, sooner.\n    doneAt(tl, d === -1 ? timings.slide.back.doneAt : timings.slide.doneAt, done);\n", '\n'],
    ["import { INK, doneAt, headerMask,", 'import { INK, headerMask,'],
    ["  // Not async, and it returns nothing: done() is called part-way, by\n  // doneAt(), and the timeline plays on past it.\n", '']
  ].reduce((done, [from, to]) => swap(done, from, to), text));

  // A baseline from before the diagnostics and @webflow/pjax-max/head, one
  // BASELINE names, has no diagnostics to import, and took head: true.
  if (config === 'without_skill') {
    const { exports = {} } = JSON.parse(execFileSync('tar', ['-xzOf', bare, 'package/package.json'], { encoding: 'utf8' }));

    edit(join(broken, 'src', 'main.js'), text => [
      ...(Object.hasOwn(exports, './debug') ? [] : [
        ["import { debug } from '@webflow/pjax-max/debug';\n", ''],
        ['\n  // Diagnostics in the console, in development only.\n  debug: import.meta.env.DEV && debug\n', '\n']
      ]),
      ...(Object.hasOwn(exports, './head') ? [] : [
        ["import { head } from '@webflow/pjax-max/head';\n", ''],
        ['  head,\n', '  head: true,\n']
      ])
    ].reduce((done, [from, to]) => swap(done, from, to), text));
  }
}

let port = 5301;

for (const { name, site } of evals) {
  for (const config of Object.keys(templates)) {
    const project = join(workspace, iteration, name, config, 'project');
    const manifest = join(project, 'package.json');

    rmSync(project, { recursive: true, force: true });
    mkdirSync(dirname(project), { recursive: true });
    const template = join(workspace, 'templates', site === 'site-with-slide' ? `${config}-with-slide` : config);

    cpSync(template, project, { recursive: true, verbatimSymlinks: true });
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replaceAll('5300', String(port)));

    // npm records the tarball by a path relative to the template; keep it true here.
    for (const file of [manifest, join(project, 'package-lock.json')]) {
      writeFileSync(file, readFileSync(file, 'utf8').replaceAll(`file:${relative(template, packages)}/`, `file:${relative(project, packages)}/`));
    }
    console.log(`${name} ${config}: ${project} (port ${port})`);
    port += 1;
  }
}
