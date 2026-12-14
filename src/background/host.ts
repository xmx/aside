/**
 * What machine the browser is running on.
 *
 * `chrome.runtime.getPlatformInfo()` is the authoritative part — it reports the
 * extension host's OS and CPU architecture and needs no permission. Version
 * numbers, device model and bitness come from User-Agent Client Hints when the
 * browser exposes them (service workers included, on current Chromium), with
 * the UA string as a last resort.
 *
 * The result is meant for one thing: picking the right installer when a page
 * offers one, e.g. `windows-x64` vs `macos-arm64`.
 */
import { currentPageTab } from './page-tab';

export type HostOs =
  | 'windows'
  | 'macos'
  | 'linux'
  | 'chromeos'
  | 'android'
  | 'openbsd'
  | 'fuchsia'
  | 'unknown';

export interface HostSystem {
  os: HostOs;
  /** Best-effort marketing name: `Windows 11`, `macOS 15.3`, `Android 14`. */
  osLabel: string;
  /** Raw platform version from client hints (`15.0.0` on Windows 11 23H2). */
  osVersion: string | null;
  /** `x64` / `arm64` / `x86` / `arm` / `mips` / ... */
  arch: string;
  bitness: 32 | 64 | null;
  /** Suggested download flavour: `windows-x64`, `macos-arm64`, ... */
  artifact: string;
  /** Words pages use for this combination, for matching asset names. */
  aliases: string[];
  mobile: boolean;
  /** Device model, mainly useful on Android. */
  model: string | null;
  /** `Microsoft Edge 141` and friends. */
  browser: string;
  /** How much of the above the browser actually told us. */
  source: 'ua-ch' | 'ua' | 'platform-only';
  userAgent: string;
}

interface Hints {
  platform?: string;
  platformVersion?: string;
  architecture?: string;
  bitness?: string;
  model?: string;
  uaFullVersion?: string;
  fullVersionList?: Array<{ brand: string; version: string }>;
  mobile?: boolean;
}

const OS_BY_PLATFORM_INFO: Record<string, HostOs> = {
  win: 'windows',
  mac: 'macos',
  linux: 'linux',
  cros: 'chromeos',
  android: 'android',
  openbsd: 'openbsd',
  fuchsia: 'fuchsia',
};

const HINT_KEYS = [
  'platform',
  'platformVersion',
  'architecture',
  'bitness',
  'model',
  'uaFullVersion',
  'fullVersionList',
] as const;

/** Runs in a tab; must stay self-contained (it is serialised). */
function collectHintsInPage(hints: readonly string[]) {
  const data = (navigator as unknown as { userAgentData?: { getHighEntropyValues?: (keys: string[]) => Promise<unknown> } })
    .userAgentData;
  if (!data?.getHighEntropyValues) return null;
  return data.getHighEntropyValues([...hints]);
}

async function readWorkerHints(): Promise<Hints | null> {
  const data = (navigator as unknown as { userAgentData?: { getHighEntropyValues?: (keys: string[]) => Promise<unknown> } })
    .userAgentData;
  if (!data?.getHighEntropyValues) return null;
  try {
    return (await data.getHighEntropyValues([...HINT_KEYS])) as Hints;
  } catch {
    return null;
  }
}

/** Falls back to a real document, where the hints are always exposed. */
async function readPageHints(): Promise<Hints | null> {
  const tab = await currentPageTab().catch(() => null);
  if (!tab?.id) return null;
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: collectHintsInPage,
      args: [[...HINT_KEYS]],
    });
    return (result?.result as Hints | null) ?? null;
  } catch {
    // chrome:// pages and the web store cannot be scripted; not an error here.
    return null;
  }
}

function normalizeArch(raw: string | undefined, hints: Hints | null): string {
  const info = (raw ?? '').toLowerCase();
  if (info === 'x86-64') return 'x64';
  if (info === 'x86-32') return 'x86';
  if (info === 'arm64' || info === 'arm') return info;
  if (info) return info; // mips, mips64, riscv64

  const fromHints = (hints?.architecture ?? '').toLowerCase();
  if (fromHints && hints?.bitness === '64') return fromHints === 'arm' ? 'arm64' : 'x64';
  if (fromHints === 'arm') return 'arm';
  if (fromHints === 'x86') return 'x86';
  return 'unknown';
}

function bitnessOf(arch: string, hints: Hints | null): 32 | 64 | null {
  if (hints?.bitness === '64') return 64;
  if (hints?.bitness === '32') return 32;
  if (arch === 'x64' || arch === 'arm64' || arch === 'mips64' || arch === 'riscv64') return 64;
  if (arch === 'x86' || arch === 'arm' || arch === 'mips') return 32;
  return null;
}

function versionFromUa(os: HostOs, ua: string): string | null {
  if (os === 'windows') return ua.match(/Windows NT (\d+\.\d+)/)?.[1] ?? null;
  // macOS has been frozen at 10_15_7 since Big Sur, so the UA version is not
  // just stale, it is wrong. Better to report nothing than "10.15.7".
  if (os === 'android') return ua.match(/Android (\d+(?:\.\d+)?)/)?.[1] ?? null;
  return null;
}

/**
 * Windows 11 reports client-hint major 13 and up (21H2 = 13, 22H2 = 14,
 * 23H2 = 15); Windows 10 stays at 12 or below. The UA string is frozen at
 * `Windows NT 10.0`, which is why it cannot tell the two apart.
 */
function windowsLabel(version: string | null, fromHints: boolean): string {
  if (!version) return 'Windows';
  const major = Number.parseInt(version, 10);
  if (!Number.isFinite(major)) return 'Windows';
  if (fromHints) return major >= 13 ? 'Windows 11' : 'Windows 10';
  return 'Windows 10 或 11';
}

function osLabelFor(os: HostOs, version: string | null, fromHints: boolean): string {
  switch (os) {
    case 'windows':
      return windowsLabel(version, fromHints);
    case 'macos':
      // Client hints carry the real macOS version; UA is frozen at 10.15.x.
      return version ? `macOS ${version}` : 'macOS';
    case 'android': {
      const major = version?.split('.')[0];
      return major ? `Android ${major}` : 'Android';
    }
    case 'chromeos':
      return 'ChromeOS';
    case 'linux':
      return 'Linux';
    case 'openbsd':
      return 'OpenBSD';
    case 'fuchsia':
      return 'Fuchsia';
    default:
      return '未知系统';
  }
}

function browserOf(hints: Hints | null, ua: string): string {
  const list = hints?.fullVersionList ?? [];
  const preferred =
    list.find((item) => /Microsoft Edge|Google Chrome/i.test(item.brand)) ??
    list.find((item) => !/Not.A.Brand|Chromium/i.test(item.brand));
  if (preferred) return `${preferred.brand} ${preferred.version.split('.')[0]}`;

  const edge = ua.match(/Edg\/(\d+)/);
  if (edge) return `Microsoft Edge ${edge[1]}`;
  const chrome = ua.match(/Chrome\/(\d+)/);
  if (chrome) return `Google Chrome ${chrome[1]}`;
  const firefox = ua.match(/Firefox\/(\d+)/);
  if (firefox) return `Firefox ${firefox[1]}`;
  return '未知浏览器';
}

function artifactFor(os: HostOs, arch: string): string {
  if (os === 'windows') return arch === 'arm64' ? 'windows-arm64' : arch === 'x86' ? 'windows-x86' : 'windows-x64';
  if (os === 'macos') return arch === 'arm64' ? 'macos-arm64' : 'macos-x64';
  if (os === 'linux') return arch === 'arm64' ? 'linux-arm64' : 'linux-x64';
  if (os === 'android') return arch === 'arm64' ? 'android-arm64' : 'android-arm';
  if (os === 'chromeos') return arch === 'arm64' ? 'chromeos-arm64' : 'chromeos-x64';
  return `${os}-${arch}`;
}

/**
 * Download pages never agree on spelling: `x64` / `amd64` / `x86_64`,
 * `macOS` / `osx` / `darwin`, `Apple Silicon` / `aarch64`. These are the tokens
 * worth matching a filename or a button label against.
 */
function aliasesFor(os: HostOs, arch: string): string[] {
  const osWords: Record<HostOs, string[]> = {
    windows: ['windows', 'win', 'win32', 'win64', 'windows nt'],
    macos: ['macos', 'mac', 'osx', 'darwin', 'apple'],
    linux: ['linux'],
    chromeos: ['chromeos', 'chrome os', 'chromebook'],
    android: ['android'],
    openbsd: ['openbsd'],
    fuchsia: ['fuchsia'],
    unknown: [],
  };
  const archWords =
    arch === 'arm64'
      ? ['arm64', 'aarch64']
      : arch === 'x64'
        ? ['x64', 'amd64', 'x86_64']
        : arch === 'arm'
          ? ['arm', 'arm32', 'armhf']
          : arch === 'x86'
            ? ['x86', 'i386', 'i686', '32-bit']
            : [arch];
  const extra = os === 'macos' && arch === 'arm64' ? ['apple silicon', 'm1', 'm2', 'm3', 'm4'] : [];
  return [...new Set([...osWords[os], ...archWords, ...extra])];
}

export async function readHostSystem(): Promise<HostSystem> {
  const platformInfo = await chrome.runtime.getPlatformInfo().catch(() => null);
  const hints = (await readWorkerHints()) ?? (await readPageHints());

  const userAgent = navigator.userAgent;
  const os =
    OS_BY_PLATFORM_INFO[platformInfo?.os ?? ''] ??
    (hints?.platform === 'Android'
      ? 'android'
      : hints?.platform === 'Chrome OS'
        ? 'chromeos'
        : hints?.platform === 'macOS'
          ? 'macos'
          : hints?.platform === 'Linux'
            ? 'linux'
            : 'unknown');

  const arch = normalizeArch(platformInfo?.arch, hints);
  const osVersion = hints?.platformVersion ?? versionFromUa(os, userAgent);
  const fromHints = Boolean(hints?.platformVersion);

  return {
    os,
    osLabel: osLabelFor(os, osVersion, fromHints),
    osVersion,
    arch,
    bitness: bitnessOf(arch, hints),
    artifact: artifactFor(os, arch),
    aliases: aliasesFor(os, arch),
    mobile: hints?.mobile ?? /Mobile|Android/i.test(userAgent),
    model: hints?.model?.trim() || null,
    browser: browserOf(hints, userAgent),
    source: fromHints ? 'ua-ch' : arch !== 'unknown' ? (osVersion ? 'ua' : 'platform-only') : 'platform-only',
    userAgent,
  };
}