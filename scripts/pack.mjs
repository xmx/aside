// Packs ./dist into release/aside-<version>.zip and .crx.
//
// - The ZIP is what Chrome Web Store / Edge Add-ons accept for upload.
// - The CRX (v3) is signed with .keys/aside.pem; the key is created on the
//   first run and must be kept: it determines the extension's ID.
import { createRequire } from 'node:module';
import { createPublicKey } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const crx3 = require('crx3');

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, 'release');
const KEY = join(ROOT, '.keys', 'aside.pem');

const manifestPath = join(DIST, 'manifest.json');
if (!existsSync(manifestPath)) {
  console.error('没有 dist/manifest.json，先运行: npm run build');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const version = manifest.version ?? '0.0.0';
const base = `aside-${version}`;

mkdirSync(OUT, { recursive: true });
mkdirSync(join(ROOT, '.keys'), { recursive: true });

const wantXml = process.argv.includes('--xml');
const crxUrl = process.env.CRX_URL;

const options = {
  keyPath: KEY,
  crxPath: join(OUT, `${base}.crx`),
  zipPath: join(OUT, `${base}.zip`),
  ...(wantXml && crxUrl
    ? { xmlPath: join(OUT, 'updates.xml'), crxURL: crxUrl, appVersion: version, browserVersion: '116' }
    : {}),
};

console.log(`aside: packing v${version} ...`);

try {
  const info = await crx3(['dist'], options);

  const kb = (path) => `${Math.round(statSync(path).size / 1024)} KB`;
  console.log(`  crx  ${options.crxPath}  (${kb(options.crxPath)})`);
  console.log(`  zip  ${options.zipPath}  (${kb(options.zipPath)})`);
  if (options.xmlPath) console.log(`  xml  ${options.xmlPath}`);
  console.log(`  key  ${KEY}${info?.newKey ? '  (newly generated)' : ''}`);
  if (info?.appId) console.log(`  id   ${info.appId}`);

  // Chrome derives the ID of an unpacked extension from its path, which means
  // "Load unpacked" and a CRX install would otherwise use separate storage.
  // Putting the public key in the manifest pins the ID for both.
  if (!manifest.key) {
    const publicKey = createPublicKey(readFileSync(KEY))
      .export({ type: 'spki', format: 'der' })
      .toString('base64');
    console.log(
      [
        '',
        '若要固定扩展 ID（让「加载已解压」与 crx 安装共用同一份数据），',
        '把下面这行加到 public/manifest.json 顶层后重新 build：',
        `  "key": "${publicKey}"`,
      ].join('\n'),
    );
  }

  console.log('\n提示：.keys/aside.pem 决定扩展 ID，别删也别提交；换 Key 等于换 ID，本地数据读不到。');
} catch (error) {
  console.error('打包失败：', error instanceof Error ? error.message : error);
  process.exit(1);
}