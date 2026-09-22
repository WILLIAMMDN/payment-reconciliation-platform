/* eslint-disable @typescript-eslint/no-require-imports */
const fileSystem = require('fs');
const pathUtil = require('path');

describe('VS03-002 Visual Compliance Regression', () => {
  const cwd = process.cwd();
  const normalizedCwd = cwd.replaceAll(String.fromCharCode(92), '/');
  const webRoot = normalizedCwd.endsWith('/apps/web') ? cwd : pathUtil.resolve(cwd, 'apps/web');
  const baseDir = pathUtil.resolve(webRoot, 'src/app/features/cash');

  const anomalyCardHtml = fileSystem.readFileSync(
    pathUtil.join(baseDir, 'ui/reconciliation-anomaly-card/reconciliation-anomaly-card.component.html'),
    'utf-8'
  );
  const anomalyCardCss = fileSystem.readFileSync(
    pathUtil.join(baseDir, 'ui/reconciliation-anomaly-card/reconciliation-anomaly-card.component.css'),
    'utf-8'
  );
  const discrepancyHtml = fileSystem.readFileSync(
    pathUtil.join(baseDir, 'pages/discrepancy-explanation-page/discrepancy-explanation-page.component.html'),
    'utf-8'
  );
  const discrepancyCss = fileSystem.readFileSync(
    pathUtil.join(baseDir, 'pages/discrepancy-explanation-page/discrepancy-explanation-page.component.css'),
    'utf-8'
  );
  const cashCloseSummaryCss = fileSystem.readFileSync(
    pathUtil.join(baseDir, 'ui/cash-close-summary/cash-close-summary.component.css'),
    'utf-8'
  );

  const pr32Files = [
    { name: 'reconciliation-anomaly-card.component.html', content: anomalyCardHtml },
    { name: 'reconciliation-anomaly-card.component.css', content: anomalyCardCss },
    { name: 'discrepancy-explanation-page.component.html', content: discrepancyHtml },
    { name: 'discrepancy-explanation-page.component.css', content: discrepancyCss },
  ];

  it('does NOT contain prohibited capsule/pill tokens (meta-pill, meta-pills-row, chip, <nz-tag)', () => {
    const forbiddenPillTokens = ['meta-pill', 'meta-pills-row', 'chip', '<nz-tag'];

    for (const file of pr32Files) {
      for (const token of forbiddenPillTokens) {
        expect(
          file.content.includes(token),
          `File "${file.name}" contains prohibited token "${token}"`
        ).toBe(false);
      }
    }
  });

  it('does NOT contain translucent/alpha or gradient styles (rgba, hsla, gradients, blur, backdrop)', () => {
    const forbiddenStyleTokens = [
      'rgba(',
      'hsla(',
      'linear-gradient',
      'radial-gradient',
      'backdrop-filter',
      'filter: blur',
      'blur(',
    ];

    for (const file of pr32Files) {
      for (const token of forbiddenStyleTokens) {
        expect(
          file.content.includes(token),
          `File "${file.name}" contains prohibited style "${token}"`
        ).toBe(false);
      }
    }
  });

  it('does NOT introduce box-shadow in VS03-002 anomaly card or discrepancy page', () => {
    expect(anomalyCardCss.includes('box-shadow')).toBe(false);
    expect(discrepancyCss.includes('box-shadow')).toBe(false);
  });

  it('reconciliation-entry-card in cash close summary has no box-shadow and has solid left border', () => {
    const cardMatch = cashCloseSummaryCss.match(/\.reconciliation-entry-card\s*\{([^}]+)\}/);
    expect(cardMatch).toBeTruthy();
    const cardBody = cardMatch ? cardMatch[1] : '';

    expect(cardBody.includes('box-shadow')).toBe(false);
    expect(cardBody).toContain('border-left: 4px solid var(--recon-color-primary)');
  });
});
