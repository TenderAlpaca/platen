// Runs the model tests (plain Node, no dependencies) and fails if any of them does.
// They report a failure by exit code, or by printing a FAIL / FAILED line.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
let failed = 0;
for (const f of readdirSync(here).filter((n) => n.endsWith('.test.mjs')).sort()) {
  const r = spawnSync(process.execPath, [join(here, f)], { encoding: 'utf8' });
  const out = `${r.stdout}${r.stderr}`;
  const bad = r.status !== 0 || /^\s*(FAIL\b|\d+ FAILED)|\bFAILED\b/m.test(out);
  console.log(`${bad ? 'FAIL' : 'ok  '} ${f}`);
  if (bad) { failed++; console.log(out.split('\n').filter((l) => /FAIL|Error|at /.test(l)).slice(0, 20).join('\n')); }
}
if (failed) { console.log(`\n${failed} test file(s) failed`); process.exit(1); }
console.log('\nall unit tests passed');
