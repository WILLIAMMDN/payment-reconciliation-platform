import fs from 'node:fs';
import path from 'node:path';

const appDir = path.resolve('src/app');
const config = fs.readFileSync(path.join(appDir, 'app.config.ts'), 'utf8');
const iconList = /const icons = \[([\s\S]*?)\];/.exec(config)?.[1];

if (!iconList) {
  throw new Error('Could not find the global NG-ZORRO icon registry.');
}

const registered = new Set(
  [...iconList.matchAll(/\b([A-Za-z]+)Outline\b/g)].map((match) =>
    match[1].replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(),
  ),
);
const missing = [];

function scan(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      scan(file);
      continue;
    }
    if (entry.name.endsWith('.spec.ts')) continue;

    const content = fs.readFileSync(file, 'utf8');
    const names = [];
    if (entry.name.endsWith('.html')) {
      for (const tag of content.matchAll(/<[^>]*\bnz-icon\b[^>]*>/g)) {
        const name = /\bnzType="([a-z-]+)"/.exec(tag[0])?.[1];
        if (name) names.push(name);
      }
    } else if (entry.name.endsWith('.ts')) {
      for (const match of content.matchAll(/\bicon:\s*'([a-z-]+)'/g)) {
        names.push(match[1]);
      }
    }
    for (const name of names) {
      if (!registered.has(name)) {
        missing.push(`${path.relative(appDir, file)}: ${name}`);
      }
    }
  }
}

scan(appDir);
if (missing.length) {
  console.error(`Unregistered NG-ZORRO icons:\n${missing.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(`NG-ZORRO icon registry check passed (${registered.size} registered icons).`);
}
