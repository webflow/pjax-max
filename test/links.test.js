import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import { findLink } from '../src/links.js';

let found;

const capture = e => {
  found = findLink(e);
  e.preventDefault();
};

function clickOn(html, selector = 'a', init = {}) {
  document.body.innerHTML = html;
  document.addEventListener('click', capture, { once: true });
  document.querySelector(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, button: 0, ...init }));
  return found;
}

afterEach(() => {
  found = undefined;
});

describe('findLink', () => {
  test('resolves clicks on a child to the link', () => {
    expect(clickOn('<a href="/x"><span>go</span></a>', 'span')?.getAttribute('href')).toBe('/x');
  });

  test.each([
    ['metaKey', { metaKey: true }],
    ['ctrlKey', { ctrlKey: true }],
    ['shiftKey', { shiftKey: true }],
    ['altKey', { altKey: true }],
    ['middle button', { button: 1 }]
  ])('ignores %s clicks', (_, init) => {
    expect(clickOn('<a href="/x">go</a>', 'a', init)).toBeNull();
  });

  test.each([
    ['target=_blank', '<a href="/x" target="_blank">go</a>'],
    ['download', '<a href="/x" download>go</a>'],
    ['data-router-disabled', '<a href="/x" data-router-disabled>go</a>'],
    ['a disabled ancestor', '<div data-router-disabled><a href="/x">go</a></div>'],
    ['no href', '<a name="x">go</a>']
  ])('ignores links with %s', (_, html) => {
    expect(clickOn(html)).toBeNull();
  });

  test('allows target=_self', () => {
    expect(clickOn('<a href="/x" target="_self">go</a>')).not.toBeNull();
  });

  test.each([
    '/report.pdf',
    '/files/archive.ZIP',
    '/photo.jpeg?size=large',
    '/feed.xml#latest',
    'https://example.com/brochure.docx'
  ])('ignores a link to a file, by its extension: %s', href => {
    expect(clickOn(`<a href="${href}">go</a>`)).toBeNull();
  });

  // What a docs site links to beside its pages: a page's Markdown copy, its
  // guide's files, its types, its own scripts, styles and data. A page whose
  // path ends in one of these is the browser's too.
  test.each([
    '/get-started.html.md',
    '/skills/pjax-max/SKILL.md#first',
    '/skills/pjax-max/recipes/mask.js',
    '/skills/pjax-max/scripts/check.mjs',
    '/dist/pjax-max.d.ts',
    '/assets/css/site.CSS',
    '/data/settings.json?v=2',
    '/blog/moving-to-next.js'
  ])('ignores a link to a site\'s own source, styles, data or Markdown: %s', href => {
    expect(clickOn(`<a href="${href}">go</a>`)).toBeNull();
  });

  // A list of file extensions, not "anything after a dot": a page's slug
  // can have a dot in it too.
  test.each([
    '/about.html',
    '/index.php',
    '/blog/moving-to-next.js/',
    '/docs/v2.1',
    '/team/jo.smith',
    '/files/report.pdf/',
    '/search?file=report.pdf',
    '/guide#notes.txt'
  ])('routes a page whose URL only looks like a file: %s', href => {
    expect(clickOn(`<a href="${href}">go</a>`)).not.toBeNull();
  });

  test('the README lists the file extensions it goes by, all of them and no others', () => {
    // `docx?` is doc and docx, `m4[av]` is m4a and m4v.
    const spell = item => {
      const optional = item.match(/^(.*)(.)\?(.*)$/);
      const either = item.match(/^(.*)\[(.+)\](.*)$/);

      if (optional) return [optional[1] + optional[3], optional[1] + optional[2] + optional[3]];
      if (either) return [...either[2]].map(char => either[1] + char + either[3]);

      return [item];
    };

    const pattern = readFileSync('src/links.js', 'utf8').match(/const FILE = \/\\\.\(\?:(.+)\)\$\/i;/)[1];
    const listed = readFileSync('README.md', 'utf8').match(/^- links to a file.*$/m)[0].match(/`([a-z0-9]+)`/g).map(item => item.slice(1, -1));

    expect(listed).toEqual(pattern.split('|').flatMap(spell).sort());

    for (const extension of listed) expect(clickOn(`<a href="/a/file.${extension}">go</a>`)).toBeNull();
  });

  test('ignores clicks something else already handled', () => {
    document.body.innerHTML = '<a href="/x">go</a>';
    const link = document.querySelector('a');

    link.addEventListener('click', e => e.preventDefault(), { once: true });
    document.addEventListener('click', e => { found = findLink(e); }, { once: true });
    link.click();

    expect(found).toBeNull();
  });

  test('finds links inside open shadow roots', () => {
    document.body.innerHTML = '<x-card></x-card>';
    const root = document.querySelector('x-card').attachShadow({ mode: 'open' });

    root.innerHTML = '<a href="/shadow"><b>go</b></a>';
    document.addEventListener('click', capture, { once: true });
    root.querySelector('b').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

    expect(found?.getAttribute('href')).toBe('/shadow');
  });
});
