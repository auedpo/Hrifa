import fs from 'node:fs';

// Usage: node lossless.mjs <old.md> <new1.md> <new2.md>
// Every non-blank line of old must appear exactly once across new1+new2.
// Prints old lines that are missing (edited or lost) and new lines that are not in old (added).
const [oldF, ...newFs] = process.argv.slice(2);
const nonBlank = (f) => fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.trim() !== '');
const oldLines = nonBlank(oldF);
const pool = new Map();
for (const f of newFs) for (const l of nonBlank(f)) pool.set(l, (pool.get(l) ?? 0) + 1);

const missing = [];
for (const l of oldLines) {
  const n = pool.get(l) ?? 0;
  if (n > 0) pool.set(l, n - 1);
  else missing.push(l);
}
const added = [...pool.entries()].flatMap(([l, n]) => Array(n).fill(l));
const short = (l) => (l.length > 110 ? `${l.slice(0, 60)} ... ${l.slice(-45)}` : l);
console.log(`old non-blank lines: ${oldLines.length}; missing from new: ${missing.length}; added in new: ${added.length}`);
console.log('\nMISSING (old lines not found verbatim):');
missing.forEach((l) => console.log(`  - ${short(l)}`));
console.log('\nADDED (new lines not in old):');
added.forEach((l) => console.log(`  + ${short(l)}`));
for (const f of newFs) console.log(`\n${f}: ${fs.statSync(f).size} B`);
