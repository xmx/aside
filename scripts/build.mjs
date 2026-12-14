// Bundles the extension into ./dist, ready for "Load unpacked".
import * as esbuild from 'esbuild';
import { cp, copyFile, mkdir, rm } from 'node:fs/promises';
import { readFileSync, watch } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PUBLIC_DIR = join(ROOT, 'public');
const PANEL_DIR = join(ROOT, 'src', 'sidepanel');
const watching = process.argv.includes('--watch');

// Stamped into every bundle so the panel can tell whether the running
// service worker was built at the same time as the page.
const BUILD_ID = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');

// The manifest is the single source of truth for the version: the store, the
// CRX filename and the panel footer all have to agree with it.
const VERSION = JSON.parse(readFileSync(join(PUBLIC_DIR, 'manifest.json'), 'utf8')).version ?? '0.0.0';

const ENTRIES = [
  {
    options: {
      entryPoints: [join(ROOT, 'src/background/index.ts')],
      outfile: join(DIST, 'background.js'),
      format: 'esm',
    },
  },
  {
    options: {
      entryPoints: [join(ROOT, 'src/content/index.ts')],
      outfile: join(DIST, 'content.js'),
      format: 'iife',
    },
  },
  {
    options: {
      entryPoints: [join(ROOT, 'src/sidepanel/main.tsx')],
      outfile: join(DIST, 'sidepanel/index.js'),
      format: 'esm',
    },
  },
  {
    options: {
      entryPoints: [join(ROOT, 'src/playground/main.ts')],
      outfile: join(DIST, 'playground/index.js'),
      format: 'iife',
    },
  },
];

const baseOptions = {
  bundle: true,
  target: ['chrome116'],
  charset: 'utf8',
  legalComments: 'none',
  minify: !watching,
  sourcemap: watching ? 'inline' : false,
  logLevel: 'info',
  loader: { '.png': 'dataurl', '.svg': 'text' },
  define: { __ASIDE_BUILD__: JSON.stringify(BUILD_ID), __ASIDE_VERSION__: JSON.stringify(VERSION) },
};

/** Copies manifest, icons and the panel HTML shell into dist. */
async function copyStatic() {
  await cp(PUBLIC_DIR, DIST, { recursive: true });
  await mkdir(join(DIST, 'sidepanel'), { recursive: true });
  await copyFile(join(PANEL_DIR, 'index.html'), join(DIST, 'sidepanel', 'index.html'));
  await mkdir(join(DIST, 'playground'), { recursive: true });
  await copyFile(join(ROOT, 'src/playground/index.html'), join(DIST, 'playground', 'index.html'));
}

async function createContexts() {
  return Promise.all(ENTRIES.map((entry) => esbuild.context({ ...baseOptions, ...entry.options })));
}

if (watching) {
  await mkdir(DIST, { recursive: true });
  await copyStatic();
  const contexts = await createContexts();
  await Promise.all(contexts.map((context) => context.watch()));
  console.log('\nAside: watching - output goes to ./dist');

  let timer = null;
  watch(PUBLIC_DIR, { recursive: true }, () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      try {
        await copyStatic();
        console.log('Aside: static assets copied');
      } catch (error) {
        console.error(error);
      }
    }, 120);
  });
} else {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });
  await copyStatic();
  const contexts = await createContexts();
  await Promise.all(contexts.map((context) => context.rebuild()));
  await Promise.all(contexts.map((context) => context.dispose()));
  console.log('\nAside: build complete -> ./dist');
}