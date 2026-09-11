describe('Visual Compliance Guard Regression Tests', () => {
  const PROHIBITED_TOKENS = [
    {
      regex: /<nz-tag\b/i,
      name: 'nz-tag',
      fileFilter: (f: string) => f.endsWith('.html') || f.endsWith('.ts'),
    },
    {
      regex: /\b(?:linear|radial)-gradient\s*\(/i,
      name: 'gradient',
      fileFilter: (f: string) => f.endsWith('.css') || f.endsWith('.html') || f.endsWith('.ts'),
    },
    {
      regex: /backdrop-filter/i,
      name: 'backdrop-filter',
      fileFilter: (f: string) => f.endsWith('.css') || f.endsWith('.html') || f.endsWith('.ts'),
    },
    {
      regex: /filter\s*:\s*blur\(/i,
      name: 'blur-filter',
      fileFilter: (f: string) => f.endsWith('.css') || f.endsWith('.html') || f.endsWith('.ts'),
    },
    {
      regex: /999px|9999px/i,
      name: 'pill-radius',
      fileFilter: (f: string) => f.endsWith('.css'),
    },
    {
      regex: /class=["'][^"']*\b(?:pill|chip)s?\b[^"']*["']/i,
      name: 'pill-chip-class',
      fileFilter: (f: string) => f.endsWith('.html') || f.endsWith('.ts'),
    },
    {
      regex: /\.[a-zA-Z0-9_-]*(?:pill|chip)[a-zA-Z0-9_-]*/i,
      name: 'pill-chip-css-selector',
      fileFilter: (f: string) => f.endsWith('.css'),
    },
  ];

  const ELEVATION_EXEMPTION = /allowed-elevation:/i;

  function scanSnippet(content: string, ext: '.html' | '.css' | '.ts') {
    const lines = content.split('\n');
    const violations: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      for (const rule of PROHIBITED_TOKENS) {
        if (rule.fileFilter(`dummy${ext}`) && rule.regex.test(line)) {
          violations.push(`Rule ${rule.name} triggered on line ${i + 1}: ${line.trim()}`);
        }
      }

      if (ext === '.css' && line.includes('box-shadow:') && !line.includes('box-shadow: none')) {
        const prevLine = i > 0 ? lines[i - 1] : '';
        if (!ELEVATION_EXEMPTION.test(line) && !ELEVATION_EXEMPTION.test(prevLine)) {
          violations.push(`Unexempted box-shadow on line ${i + 1}: ${line.trim()}`);
        }
      }

      if (ext === '.css' && (line.includes('rgba(') || line.includes('hsla('))) {
        const prevLine = i > 0 ? lines[i - 1] : '';
        if (!ELEVATION_EXEMPTION.test(line) && !ELEVATION_EXEMPTION.test(prevLine)) {
          violations.push(`Unexempted translucent color on line ${i + 1}: ${line.trim()}`);
        }
      }
    }

    return violations;
  }

  describe('Rule Scanner unit assertions', () => {
    it('detects <nz-tag> in templates', () => {
      const html = `<div class="container"><nz-tag nzColor="blue">Active</nz-tag></div>`;
      const violations = scanSnippet(html, '.html');
      expect(violations.some((v) => v.includes('nz-tag'))).toBe(true);
    });

    it('detects gradients in css', () => {
      const css = `.hero { background: linear-gradient(180deg, #fff, #000); }`;
      const violations = scanSnippet(css, '.css');
      expect(violations.some((v) => v.includes('gradient'))).toBe(true);
    });

    it('detects backdrop-filter in css', () => {
      const css = `.glass-panel { backdrop-filter: blur(8px); }`;
      const violations = scanSnippet(css, '.css');
      expect(violations.some((v) => v.includes('backdrop-filter'))).toBe(true);
    });

    it('detects 999px border-radius in css', () => {
      const css = `.capsule { border-radius: 999px; }`;
      const violations = scanSnippet(css, '.css');
      expect(violations.some((v) => v.includes('pill-radius'))).toBe(true);
    });

    it('detects pill and chip classes in markup and css', () => {
      const html = `<span class="status-pill">Active</span>`;
      const css = `.user-chip { display: inline-flex; }`;
      expect(scanSnippet(html, '.html').some((v) => v.includes('pill-chip-class'))).toBe(true);
      expect(scanSnippet(css, '.css').some((v) => v.includes('pill-chip-css-selector'))).toBe(true);
    });

    it('detects unexempted box-shadow in css', () => {
      const css = `.card { box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1); }`;
      const violations = scanSnippet(css, '.css');
      expect(violations.some((v) => v.includes('Unexempted box-shadow'))).toBe(true);
    });

    it('allows box-shadow: none without exemption', () => {
      const css = `.btn { box-shadow: none; }`;
      const violations = scanSnippet(css, '.css');
      expect(violations.length).toBe(0);
    });

    it('allows box-shadow and rgba with allowed-elevation comment', () => {
      const css = `
        .modal-container {
          /* allowed-elevation: modal dialog overlay */
          box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
        }
      `;
      const violations = scanSnippet(css, '.css');
      expect(violations.length).toBe(0);
    });
  });
});
