declare const process: { cwd: () => string };
declare const Buffer: { from: (data: number[]) => { equals: (other: unknown) => boolean } };

interface FsModule {
  existsSync: (path: string) => boolean;
  readFileSync: (path: string, encoding?: string) => string & { subarray: (start: number, end: number) => { equals: (other: unknown) => boolean } };
}

interface PathModule {
  resolve: (...paths: string[]) => string;
  join: (...paths: string[]) => string;
}

declare function require(module: 'fs'): FsModule;
declare function require(module: 'path'): PathModule;

const fs = require('fs');
const path = require('path');

describe('PWA Manifest and Service Worker Config Validation', () => {
  const cwd = process.cwd();
  const normalizedCwd = cwd.replaceAll(String.fromCharCode(92), '/');
  const webRoot = normalizedCwd.endsWith('/apps/web') ? cwd : path.resolve(cwd, 'apps/web');
  const manifestPath = path.resolve(webRoot, 'public/manifest.webmanifest');
  const ngswConfigPath = path.resolve(webRoot, 'ngsw-config.json');
  const iconsDir = path.resolve(webRoot, 'public/icons');

  it('should have a valid manifest.webmanifest with required PWA installability fields', () => {
    expect(fs.existsSync(manifestPath)).toBe(true);
    const content = fs.readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(content);

    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toBe('#255DFF');
    expect(manifest.background_color).toBe('#FFFFFF');
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    const has192 = manifest.icons.some(
      (icon: { sizes: string; src: string }) => icon.sizes === '192x192'
    );
    const has512 = manifest.icons.some(
      (icon: { sizes: string; src: string }) => icon.sizes === '512x512'
    );
    const hasMaskable = manifest.icons.some(
      (icon: { purpose?: string }) => icon.purpose === 'maskable'
    );

    expect(has192).toBe(true);
    expect(has512).toBe(true);
    expect(hasMaskable).toBe(true);
  });

  it('should brand every user-visible install and metadata surface as Qadra', () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const indexHtml = fs.readFileSync(path.resolve(webRoot, 'src/index.html'), 'utf8');

    expect(manifest.name).toBe('Qadra - Control de Pagos y Ventas');
    expect(manifest.short_name).toBe('Qadra');
    expect(indexHtml).toContain('<title>Qadra</title>');
    expect(indexHtml).toContain('<meta name="apple-mobile-web-app-title" content="Qadra">');
    expect(indexHtml).toContain('<noscript>Se requiere JavaScript para utilizar Qadra.</noscript>');

    const legacyBrand = /\brecon(?:\s+platform)?\b/i;
    expect(JSON.stringify([manifest.name, manifest.short_name, manifest.description])).not.toMatch(legacyBrand);
    const title = /<title>([^<]*)<\/title>/.exec(indexHtml)?.[1] ?? '';
    const appleTitle = /apple-mobile-web-app-title" content="([^"]*)"/.exec(indexHtml)?.[1] ?? '';
    const description = /name="description" content="([^"]*)"/.exec(indexHtml)?.[1] ?? '';
    const noscript = /<noscript>([^<]*)<\/noscript>/.exec(indexHtml)?.[1] ?? '';
    for (const text of [title, appleTitle, description, noscript]) {
      expect(text).not.toMatch(legacyBrand);
    }
  });

  it('should have generated valid icon files on disk matching manifest', () => {
    expect(fs.existsSync(path.join(iconsDir, 'icon-192x192.png'))).toBe(true);
    expect(fs.existsSync(path.join(iconsDir, 'icon-512x512.png'))).toBe(true);
    expect(fs.existsSync(path.join(iconsDir, 'icon-maskable-192x192.png'))).toBe(true);
    expect(fs.existsSync(path.join(iconsDir, 'icon-maskable-512x512.png'))).toBe(true);

    // Verify PNG magic signature \x89PNG\r\n\x1a\n
    const buf192 = fs.readFileSync(path.join(iconsDir, 'icon-192x192.png'));
    expect(buf192.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
  });

  it('should enforce strict Financial Cache Policy in ngsw-config.json', () => {
    expect(fs.existsSync(ngswConfigPath)).toBe(true);
    const content = fs.readFileSync(ngswConfigPath, 'utf8');
    const ngswConfig = JSON.parse(content);

    // Invariant: Zero financial or API caching
    // If dataGroups exist, they may only cache static third-party runtimes (e.g., local OCR), never APIs
    if (ngswConfig.dataGroups) {
      for (const group of ngswConfig.dataGroups as Array<{ name: string; urls: string[] }>) {
        expect(group.name).toBe('local-ocr-runtime');
        for (const url of group.urls) {
          expect(url).not.toContain('/api/');
          expect(url).not.toMatch(/\/api\b/i);
          expect(url.startsWith('https://cdn.jsdelivr.net/')).toBe(true);
        }
      }
    }

    // Asset groups should only cache shell and static assets
    expect(Array.isArray(ngswConfig.assetGroups)).toBe(true);
    const appGroup = ngswConfig.assetGroups.find(
      (g: { name: string }) => g.name === 'app'
    );
    expect(appGroup).toBeDefined();

    // Navigation URLs must bypass API and health checks
    expect(ngswConfig.navigationUrls).toContain('!/api/**');
    expect(ngswConfig.navigationUrls).toContain('!/health');
    expect(ngswConfig.navigationUrls).toContain('!/ready');
  });

  it('if production ngsw.json exists, confirm /api/ does NOT appear as a cacheable resource', () => {
    const prodNgswPath = path.resolve(webRoot, 'dist/web/browser/ngsw.json');
    if (fs.existsSync(prodNgswPath)) {
      const prodNgsw = JSON.parse(fs.readFileSync(prodNgswPath, 'utf8'));

      // Check dataGroups: never cache APIs or financial endpoints
      if (prodNgsw.dataGroups) {
        for (const group of prodNgsw.dataGroups as Array<{ name: string; patterns?: string[]; urls?: string[] }>) {
          for (const pattern of group.patterns || group.urls || []) {
            expect(pattern).not.toContain('/api/');
            expect(pattern).not.toMatch(/\/api\b/i);
          }
        }
      }

      // Check assetGroups
      for (const group of prodNgsw.assetGroups || []) {
        for (const pattern of group.patterns || []) {
          expect(pattern).not.toContain('/api/');
        }
      }

      // Check hashTable
      for (const url of Object.keys(prodNgsw.hashTable || {})) {
        expect(url).not.toMatch(/^\/?api\//);
      }
    }
  });
});
