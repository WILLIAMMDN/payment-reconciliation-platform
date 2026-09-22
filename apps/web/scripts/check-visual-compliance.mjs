import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webSrcDir = path.resolve(__dirname, '../src');

const PROHIBITED_TOKENS = [
  {
    regex: /<nz-tag\b/i,
    message: 'Prohibited <nz-tag> found. Use semantic HTML elements with tokens instead.',
    fileFilter: (f) => f.endsWith('.html') || f.endsWith('.ts'),
  },
  {
    regex: /\b(?:linear|radial)-gradient\s*\(/i,
    message: 'Prohibited gradient found. Only solid backgrounds are permitted.',
    fileFilter: (f) => f.endsWith('.css') || f.endsWith('.html') || f.endsWith('.ts'),
  },
  {
    regex: /backdrop-filter/i,
    message: 'Prohibited backdrop-filter found. Glassmorphism is strictly banned.',
    fileFilter: (f) => f.endsWith('.css') || f.endsWith('.html') || f.endsWith('.ts'),
  },
  {
    regex: /filter\s*:\s*blur\(/i,
    message: 'Prohibited blur filter found. Decorative blur is strictly banned.',
    fileFilter: (f) => f.endsWith('.css') || f.endsWith('.html') || f.endsWith('.ts'),
  },
  {
    regex: /999px|9999px/i,
    message: 'Prohibited pill radius found (999px/9999px). Use disciplined token radiuses.',
    fileFilter: (f) => f.endsWith('.css'),
  },
  {
    regex: /class=["'][^"']*\b(?:pill|chip)s?\b[^"']*["']/i,
    message: 'Prohibited "pill" or "chip" class name in markup.',
    fileFilter: (f) => f.endsWith('.html') || f.endsWith('.ts'),
  },
  {
    regex: /\.[a-zA-Z0-9_-]*(?:pill|chip)[a-zA-Z0-9_-]*/i,
    message: 'Prohibited "pill" or "chip" selector in CSS.',
    fileFilter: (f) => f.endsWith('.css'),
  },
  {
    regex: /class=["'][^"']*\b(?:status-dot|badge-dot|network-dot|dot-active|dot-inactive|dot-closed)\b[^"']*["']/i,
    message: 'Prohibited decorative status dot in markup. Use the shared StatusTag component or meaningful text/icon state.',
    fileFilter: (f) => f.endsWith('.html') || f.endsWith('.ts'),
  },
  {
    regex: /\.(?:status-dot|badge-dot|network-dot|dot-active|dot-inactive|dot-closed)\b/i,
    message: 'Prohibited decorative status-dot selector in CSS.',
    fileFilter: (f) => f.endsWith('.css'),
  },
  {
    regex: /#(?:255dff|2962ff|b8ff00|befa2f)\b/i,
    message: 'Raw Qadra brand color found in CSS. Use the design-token variables instead.',
    fileFilter: (f) => f.endsWith('.css'),
  },
];

const ELEVATION_EXEMPTION = /allowed-elevation:/i;

function scanFile(filePath) {
  if (filePath.endsWith('.spec.ts')) {
    return [];
  }

  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  const violations = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;

    // Check prohibited tokens
    for (const rule of PROHIBITED_TOKENS) {
      if (rule.fileFilter(filePath) && rule.regex.test(line)) {
        violations.push({
          file: filePath,
          line: lineNum,
          content: line.trim(),
          message: rule.message,
        });
      }
    }

    // Check box-shadow in CSS without allowed-elevation exemption
    if (filePath.endsWith('.css') && line.includes('box-shadow:') && !line.includes('box-shadow: none')) {
      const prevLine = i > 0 ? lines[i - 1] : '';
      if (!ELEVATION_EXEMPTION.test(line) && !ELEVATION_EXEMPTION.test(prevLine)) {
        violations.push({
          file: filePath,
          line: lineNum,
          content: line.trim(),
          message: 'Unexempted box-shadow found. Document allowed elevation using /* allowed-elevation: <reason> */ if permitted, or remove it.',
        });
      }
    }

    // Check rgba / hsla in CSS without allowed-elevation exemption
    if (filePath.endsWith('.css') && (line.includes('rgba(') || line.includes('hsla('))) {
      const prevLine = i > 0 ? lines[i - 1] : '';
      if (!ELEVATION_EXEMPTION.test(line) && !ELEVATION_EXEMPTION.test(prevLine)) {
        violations.push({
          file: filePath,
          line: lineNum,
          content: line.trim(),
          message: 'Unexempted rgba/hsla translucent color found. Document allowed elevation or use solid tokens.',
        });
      }
    }
  }

  return violations;
}

function collectFiles(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      results = results.concat(collectFiles(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

const allFiles = collectFiles(webSrcDir);
let totalViolations = [];

for (const file of allFiles) {
  const v = scanFile(file);
  if (v.length > 0) {
    totalViolations = totalViolations.concat(v);
  }
}

if (totalViolations.length > 0) {
  console.error('\n🚨 VISUAL COMPLIANCE VIOLATIONS DETECTED:');
  console.error('===========================================\n');
  for (const item of totalViolations) {
    const relPath = path.relative(path.resolve(__dirname, '../..'), item.file);
    console.error(`  ${relPath}:${item.line}`);
    console.error(`    -> ${item.message}`);
    console.error(`    Line: ${item.content}\n`);
  }
  console.error(`Total violations: ${totalViolations.length}`);
  process.exit(1);
} else {
  console.log(`✅ Visual compliance check passed! Clean UI across ${allFiles.length} files in apps/web/src.`);
  process.exit(0);
}
