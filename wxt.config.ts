import { mkdirSync, appendFileSync } from 'node:fs';
import { defineConfig } from 'wxt';

const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'";

/** The runtime ships once, from public/ort. Without this the bundler adds a second 27 MB copy. */
const singleRuntime = () => ({
  name: 'tabmind-single-runtime',
  generateBundle(_: unknown, bundle: Record<string, unknown>) { for (const f of Object.keys(bundle)) if (/ort-wasm.*\.wasm$/.test(f)) delete bundle[f]; },
});

/** Lists which packages really end up in the build, for scripts/notices.mjs. */
const listPackages = () => ({
  name: 'tabmind-list-packages',
  generateBundle(_: unknown, bundle: Record<string, { type: string; modules?: Record<string, { renderedLength: number }>; originalFileNames?: string[] }>) {
    const ids = Object.values(bundle).flatMap((c) => (c.type === 'chunk' ? Object.entries(c.modules ?? {}).filter(([, m]) => m.renderedLength > 0).map(([id]) => id) : c.originalFileNames ?? []));
    mkdirSync('.artifacts', { recursive: true });
    appendFileSync('.artifacts/bundled.txt', ids.filter((i) => i.includes('node_modules')).join('\n') + '\n');
  },
});

export default defineConfig({
  srcDir: 'src',
  publicDir: 'public',
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  webExt: { disabled: true },
  zip: { artifactTemplate: '{{name}}-{{version}}-{{browser}}.zip', sourcesTemplate: '{{name}}-{{version}}-sources.zip', excludeSources: ['public/models/**', 'public/ort/**', '.artifacts/**', 'graphify-out/**'] },
  vite: ({ mode }) => ({
    build: { sourcemap: false, chunkSizeWarningLimit: 1500, target: 'es2022' },
    worker: { format: 'es' as const, plugins: () => [singleRuntime(), listPackages()] },
    plugins: [singleRuntime(), listPackages()],
    define: { __FIXTURES__: JSON.stringify(mode !== 'production'), __VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0') },
  }),
  manifest: ({ browser, command }) => ({
    name: 'TabMind',
    short_name: 'TabMind',
    description: 'Save an interrupted task and return to the right tabs. Everything stays on this device.',
    permissions: ['tabs', 'storage', 'activeTab', 'scripting'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    incognito: 'not_allowed',
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    action: { default_title: 'Open TabMind', default_icon: { 16: 'icon/16.png', 32: 'icon/32.png' } },
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+Shift+S' }, description: 'Open TabMind and search' },
      'open-organizer': { suggested_key: { default: 'Alt+Shift+O' }, description: 'Open the full organizer' },
    },
    ...(command === 'build' ? { content_security_policy: { extension_pages: CSP } } : {}),
    ...(browser === 'firefox'
      ? { browser_specific_settings: { gecko: { id: '{7c0c2d0a-5b1e-4f0e-9a52-3d6f7b1e8c44}', strict_min_version: '142.0', data_collection_permissions: { required: ['none'] } } } }
      : { minimum_chrome_version: '120' }),
  }),
});
