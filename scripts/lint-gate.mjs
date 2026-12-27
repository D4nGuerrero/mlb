import { ESLint } from 'eslint';
import fs from 'node:fs';
import path from 'node:path';

const baseline = new URL('./lint-baseline.json', import.meta.url);
const eslint = new ESLint();
const results = await eslint.lintFiles(['src', 'scripts', 'vite.config.js', 'tailwind.config.js', 'eslint.config.js']);
const counts = {};
for (const file of results) {
  const lines = file.source?.split(/\r?\n/) ?? [];
  for (const issue of file.messages) {
    const name = path.relative(process.cwd(), file.filePath).split(path.sep).join('/');
    const key = [name, issue.ruleId ?? 'parse', lines[issue.line - 1]?.trim()].join(' | ');
    counts[key] = (counts[key] ?? 0) + 1;
  }
}
if (process.argv.includes('--write')) {
  fs.writeFileSync(baseline, JSON.stringify(counts, null, 2) + '\n');
} else {
  const allowed = JSON.parse(fs.readFileSync(baseline));
  for (const [key, count] of Object.entries(counts)) {
    if (count > (allowed[key] ?? 0)) {
      console.error('New lint finding', key);
      process.exitCode = 1;
    }
  }
  console.log(Object.values(counts).reduce((sum, n) => sum + n, 0), 'lint findings compared to baseline');
}
