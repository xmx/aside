/**
 * A build id injected by esbuild (`define: { __ASIDE_BUILD__ }`).
 *
 * The side panel page is re-read from disk every time it opens, while the
 * MV3 service worker keeps running the script it was registered with until
 * the extension itself is reloaded. Comparing the two ids tells us when the
 * page is newer than the worker — otherwise that shows up as mysterious
 * "unknown request" errors.
 */
declare const __ASIDE_BUILD__: string;
declare const __ASIDE_VERSION__: string;

export const BUILD_ID = typeof __ASIDE_BUILD__ === 'string' ? __ASIDE_BUILD__ : 'dev';

/**
 * The manifest version, stamped in at build time so the panel footer, the MCP
 * client info and `release/aside-<version>.{zip,crx}` can never disagree.
 */
export const VERSION = typeof __ASIDE_VERSION__ === 'string' ? __ASIDE_VERSION__ : 'dev';