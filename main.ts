// Token Radar — a working token-radar-01 entry (Node 22, standard library only).
//
// The run has five steps, in order:
//   1. read the sealed snapshot from /input/snapshot.json (or --input <file|dir>);
//   2. score every pre-token protocol with the model in lib/model.ts;
//   3. write the ranked board to /output/board.json and the dashboard data to /output/data.js;
//   4. copy this repository's dashboard/ and screenshots/ into /output;
//   5. write /output/dossier.json, the summary the judge reads, with the vendored make.fun library.
//
// The dashboard is a static page, no framework and no network: dashboard/index.html,
// dashboard/app.css and dashboard/app.js read /output/data.js, which this program writes
// from the same board. It covers the watchlist, states the model and gives every protocol
// a farm plan.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import type { BoardRow, RadarData } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const GATE = {
  textMaxBytes: 65_536,
  screenshotMax: 4,
  screenshotMaxBytes: 524_288,
  dashboardMaxFiles: 400,
  dashboardMaxBytes: 4_194_304,
};
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

interface CliOptions {
  input: string;
  output: string;
}

/** Read one `--name <value>` (or `--name=<value>`) out of argv, or the fallback. */
function readFlag(argv: string[], name: string, fallback: string): string {
  const at = argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < argv.length) return argv[at + 1]!;
  const withEquals = argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

/** Parse the command line into the two paths this run needs. */
function parseArgs(argv: string[]): CliOptions {
  return {
    input: readFlag(argv, 'input', '/input'),
    output: readFlag(argv, 'output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output'),
  };
}

/** A snapshot path is a file, or a directory holding snapshot.json. */
function resolveSnapshotPath(input: string): string {
  return input.endsWith('.json') ? input : join(input, 'snapshot.json');
}

/** Print a failure to stderr and stop with the given code. */
function fail(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyDirectory(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

/** Write the ranked board and the dashboard data script. */
function writeBoard(out: string, board: BoardRow[], radar: RadarData): void {
  writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
  writeFileSync(join(out, 'data.js'), dataScript(radar));
}

/** The screenshots the gate wants: at least 3, each with a plain file name. */
function checkScreenshots(shots: string[]): void {
  if (shots.length < 3) {
    fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`, 1);
  }
  for (const name of shots) {
    if (!IMAGE_NAME.test(name)) {
      fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
    }
  }
}

/** Report what the run scored and wrote, in the exact shape the starter printed. */
function report(out: string, snapshot: { protocols: unknown[]; watchlist: unknown[] }, board: BoardRow[], radar: RadarData, shots: string[]): void {
  process.stdout.write(
    `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
      `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
  );
}

function main(): void {
  const { input, output } = parseArgs(process.argv);

  // 1. Read the sealed snapshot.
  const snapshotFile = resolveSnapshotPath(input);
  if (!existsSync(snapshotFile)) {
    fail(`no snapshot at ${snapshotFile}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
  }
  const snapshot = parseSnapshot(readFileSync(snapshotFile, 'utf8'));

  // 2. Score every pre-token protocol, and refuse a board the gate rejects.
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) {
    fail(`the model wrote a board the gate refuses: ${issue}`, 1);
  }

  // 3. Write the board and the dashboard data.
  mkdirSync(output, { recursive: true });
  writeBoard(output, board, radar);

  // 4. Copy the dashboard and the screenshots into the output.
  copyDirectory(join(here, 'dashboard'), join(output, 'dashboard'));
  const shots = copyDirectory(join(here, 'screenshots'), join(output, 'screenshots'));
  checkScreenshots(shots);

  // 5. The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
  writeFileSync(
    join(output, 'dossier.json'),
    buildDossier(output, {
      text_max_bytes: GATE.textMaxBytes,
      screenshots: { max: GATE.screenshotMax, max_bytes: GATE.screenshotMaxBytes },
      dashboard: { max_files: GATE.dashboardMaxFiles, max_bytes: GATE.dashboardMaxBytes },
    }),
  );

  report(output, snapshot, board, radar, shots);
}

main();
