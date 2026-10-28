// The recipes, as shipped, pass the guide's own checks in a real browser.
// Serves the repo, runs skills/pjax-max/scripts/check.mjs against
// examples/recipes/, and exits with its status. Needs Chrome, and dist/ built.
//
//   npm run test:browser                 (builds first)
//   node test/browser.mjs --out frames   (extra arguments go to check.mjs)

import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' };

const server = createServer((request, response) => {
  const file = join(root, normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname)));

  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }

  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(response);
});

await new Promise(done => server.listen(0, '127.0.0.1', done));

const check = spawn(process.execPath, [
  join(root, 'skills/pjax-max/scripts/check.mjs'),
  `http://127.0.0.1:${server.address().port}/examples/recipes/index.html`,
  ...process.argv.slice(2)
], { cwd: root, stdio: 'inherit' });

check.on('exit', code => {
  server.close();
  process.exit(code ?? 1);
});
