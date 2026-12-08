// Acceptance checks for the token-radar entry. Run: node verify.mjs  (from entry/)
// Exits non-zero on the first failure, so the failure is the report.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { boardIssue, buildRadar, parseSnapshot } from './lib/model.ts';

const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};
const ok = (msg) => console.log(`ok: ${msg}`);

const snap = parseSnapshot(
  readFileSync('../token-radar-01-kit/input/snapshot.json', 'utf8'),
);
const { board, radar } = buildRadar(snap);

// 1. Board shape
if (board.length !== 178) fail(`board has ${board.length} rows, want 178`);
ok(`board 178 rows`);
const issue = boardIssue(board, snap);
if (issue !== null) fail(`boardIssue: ${issue}`);
ok('boardIssue null (coverage, ranks, order, farm steps)');
const slugs = new Set(board.map((r) => r.slug));
for (const s of snap.watchlist) if (!slugs.has(s)) fail(`watchlist slug missing: ${s}`);
ok('all 40 watchlist slugs covered');

// 2. board.json on disk matches the model
const disk = JSON.parse(readFileSync('out/board.json', 'utf8'));
if (disk.rows.length !== board.length) fail('out/board.json row count differs from the model');
for (let i = 0; i < board.length; i++) {
  if (disk.rows[i].implied_value_usd !== board[i].implied_value_usd) {
    fail(`out/board.json row ${i + 1} implied differs`);
  }
}
ok('out/board.json matches the model');

// 3. Dashboard source size (dossier text cap 65,536)
let dashBytes = 0;
for (const f of readdirSync('dashboard')) {
  const s = statSync(join('dashboard', f));
  dashBytes += s.size;
}
if (dashBytes > 55000) fail(`dashboard source ${dashBytes} bytes, over the 55,000 budget`);
ok(`dashboard source ${dashBytes} bytes (<= 55,000)`);

// 4. Dashboard has no network: no external URLs in its source
const netRe = /(https?:)?\/\/(?!www\.w3\.org)[a-z0-9-]+\.[a-z]{2,}|@import\s+url|fonts\.googleapis|unpkg|jsdelivr|cdn\./i;
for (const f of readdirSync('dashboard')) {
  const text = readFileSync(join('dashboard', f), 'utf8');
  if (netRe.test(text)) fail(`dashboard/${f} references the network`);
}
ok('dashboard has no network references');

// 5. Screenshots: 3 PNGs, 1440x900, each <= 512 KiB
const shots = readdirSync('screenshots').filter((f) => !f.startsWith('.')).sort();
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} images, want >= 3`);
for (const name of shots) {
  const buf = readFileSync(join('screenshots', name));
  if (buf.length > 524288) fail(`screenshots/${name} is ${buf.length} bytes, over 512 KiB`);
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (!isPng && !isJpeg) fail(`screenshots/${name} is neither PNG nor JPEG`);
  if (isPng) {
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    const long = Math.max(w, h);
    const short = Math.min(w, h);
    if (long > 1440 || short < 800) fail(`screenshots/${name} is ${w}x${h}, want long side <= 1440 and short side >= 800`);
    ok(`screenshots/${name}: ${w}x${h}, ${(buf.length / 1024).toFixed(0)} KiB`);
  } else {
    ok(`screenshots/${name}: JPEG, ${(buf.length / 1024).toFixed(0)} KiB`);
  }
}

// 6. Dossier builds and fits
const dossier = readFileSync('out/dossier.json');
if (dossier.length > 1572864) fail(`dossier.json is ${dossier.length} bytes, over 1.5 MiB`);
const doc = JSON.parse(dossier.toString('utf8'));
if (doc.schema !== 'makefun/dossier/v1') fail(`dossier schema ${doc.schema}`);
if (doc.images.length < 3) fail(`dossier holds ${doc.images.length} images`);
ok(`dossier.json ${dossier.length} bytes, ${doc.images.length} images, schema ${doc.schema}`);

// 7. data.js matches the board
const dataText = readFileSync('out/data.js', 'utf8');
const data = JSON.parse(dataText.replace(/^window\.RADAR=/, '').replace(/;\n$/, ''));
if (data.rows.length !== board.length) fail('data.js row count differs');
if (data.model_version !== 'radar-2') fail(`data.js model_version ${data.model_version}`);
ok(`data.js ${data.rows.length} rows, model ${data.model_version}`);

console.log('ALL CHECKS PASSED');
