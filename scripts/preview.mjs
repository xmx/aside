// Local preview of the side panel in a normal browser tab. Not part of the
// extension package: everything is written to ./.preview
import * as esbuild from 'esbuild';
import { createServer } from 'node:http';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.preview');
const PORT = Number(process.env.PORT ?? 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.map': 'application/json',
};

await mkdir(OUT, { recursive: true });
await copyFile(join(ROOT, 'src/preview/index.html'), join(OUT, 'index.html'));
await copyFile(join(ROOT, 'src/preview/test.html'), join(OUT, 'test.html'));

const context = await esbuild.context({
  entryPoints: [join(ROOT, 'src/preview/main.tsx')],
  outfile: join(OUT, 'app.js'),
  bundle: true,
  format: 'esm',
  target: ['chrome116'],
  charset: 'utf8',
  sourcemap: 'inline',
  logLevel: 'warning',
  loader: { '.png': 'dataurl' },
  define: {
    __ASIDE_BUILD__: JSON.stringify('preview'),
    __ASIDE_VERSION__: JSON.stringify(
      JSON.parse(await readFile(new URL('../public/manifest.json', import.meta.url), 'utf8')).version,
    ),
  },
});
await context.watch();

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const pathname = url.pathname === '/' ? '/index.html' : url.pathname;

  // Stand-in /models endpoint so the settings picker can be tried in preview.
  if (pathname === '/mock/v1/models') {
    const ids = [
      'claude-sonnet-4-5',
      'deepseek-chat',
      'deepseek-reasoner',
      'gemini-2.5-pro',
      'gpt-4o',
      'gpt-4o-mini',
      'gpt-4.1',
      'gpt-4.1-mini',
      'o4-mini',
      'qwen-max',
      'qwen-plus',
      'text-embedding-3-small',
      'text-embedding-3-large',
    ];
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ object: 'list', data: ids.map((id) => ({ id, object: 'model' })) }));
    return;
  }

  const file = normalize(join(OUT, decodeURIComponent(pathname)));

  if (!file.startsWith(OUT)) {
    response.writeHead(403).end('forbidden');
    return;
  }

  try {
    const body = await readFile(file);
    response
      .writeHead(200, {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      })
      .end(body);
  } catch {
    response.writeHead(404).end('not found');
  }
});

server.listen(PORT, () => {
  console.log(`\nAside preview -> http://localhost:${PORT}/`);
  console.log(`  加 ?demo 参数可查看带对话的状态\n`);
});