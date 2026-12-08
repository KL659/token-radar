// Failing-first tests for the radar-2 model. Run: node --test tests/model.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODEL,
  MODEL_VERSION,
  ageDays,
  impliedValue,
  isPreToken,
  isRankable,
  isBoardRow,
  categoryMultiple,
  comparables,
  buildBoard,
  buildRadar,
  boardIssue,
  farmSteps,
  parseSnapshot,
} from '../lib/model.ts';

const here = dirname(fileURLToPath(import.meta.url));
const snapshot = parseSnapshot(
  readFileSync(join(here, '..', '..', 'token-radar-01-kit', 'input', 'snapshot.json'), 'utf8'),
);

const bySlug = (slug) => snapshot.protocols.find((p) => p.slug === slug);

test('model version is radar-2', () => {
  assert.equal(MODEL_VERSION, 'radar-2');
});

test('categoryMultiple: Dexs median ~0.342, Lending ~0.132, from live comparables', () => {
  const comps = comparables(snapshot);
  const dexs = comps.find((c) => c.category === 'Dexs');
  const lending = comps.find((c) => c.category === 'Lending');
  assert.ok(dexs && dexs.n >= 3, 'Dexs needs >= 3 live comparables');
  assert.ok(Math.abs(dexs.median_multiple - 0.342) < 0.02, `Dexs median ${dexs?.median_multiple}`);
  assert.ok(lending && lending.n >= 3, 'Lending needs >= 3 live comparables');
  assert.ok(Math.abs(lending.median_multiple - 0.132) < 0.02, `Lending median ${lending?.median_multiple}`);
});

test('categoryMultiple: clamped to [0.05, 1.5] and falls back when n < 2', () => {
  const comps = comparables(snapshot);
  for (const c of comps) {
    assert.ok(c.median_multiple >= 0.05 && c.median_multiple <= 1.5, `${c.category}: ${c.median_multiple}`);
    assert.ok(Number.isInteger(c.n) && c.n >= 1, `${c.category}: n=${c.n}`);
  }
  // Prediction Market has 1 live comparable with a 400x ratio: must fall back, not 400.
  const pred = categoryMultiple(snapshot, 'Prediction Market');
  assert.ok(pred >= 0.05 && pred <= 1.5, `Prediction Market multiple ${pred}`);
  assert.ok(pred < 2, 'must not use the 400x outlier');
  // Onchain Capital Allocator has 2 thin live comparables (0.019, 0.006) plus one dead
  // $0 token: it must use its own signal (clamped to the 0.05 floor), not the fallback.
  const oca = categoryMultiple(snapshot, 'Onchain Capital Allocator');
  assert.equal(oca, 0.05, `Onchain Capital Allocator multiple ${oca}`);
  // A category with no live comparables at all falls back to the overall median.
  const none = categoryMultiple(snapshot, 'No Such Category');
  assert.ok(none >= 0.05 && none <= 1.5, `fallback multiple ${none}`);
});

test('impliedValue: category multiple drives the value, chain breadth adds a bonus', () => {
  const dex = bySlug('bittensor-dtao'); // Dexs, 1 chain
  const r1 = impliedValue(dex, snapshot.as_of, MODEL, snapshot);
  assert.ok(r1.categoryMultiple > 0.3 && r1.categoryMultiple < 0.4, `Dexs multiple ${r1.categoryMultiple}`);
  assert.equal(r1.chainMult, 1.0, 'single chain means no breadth bonus');
  const multi = { ...dex, chains: ['Ethereum', 'Solana', 'Base', 'Arbitrum', 'Optimism', 'Polygon'] };
  const r2 = impliedValue(multi, snapshot.as_of, MODEL, snapshot);
  assert.equal(r2.chainMult, 1.1, 'six chains cap the breadth bonus at 1.10');
  assert.ok(r2.implied > r1.implied, 'breadth must raise implied value');
  // Same record, different name: the same implied value (no name special-casing).
  const renamed = { ...dex, name: 'Totally Different Name', slug: 'totally-different' };
  const r3 = impliedValue(renamed, snapshot.as_of, MODEL, snapshot);
  assert.equal(r3.implied, r1.implied, 'name must not change the score');
});

test('impliedValue: growth and maturity multipliers behave', () => {
  const p = bySlug('gauntlet');
  const base = impliedValue(p, snapshot.as_of, MODEL, snapshot);
  const fast = impliedValue({ ...p, change_7d: 120 }, snapshot.as_of, MODEL, snapshot);
  const slow = impliedValue({ ...p, change_7d: -60 }, snapshot.as_of, MODEL, snapshot);
  assert.ok(fast.implied > base.implied && base.implied > slow.implied, 'growth must move the value');
  assert.equal(base.growthMult, 1 + (Math.min(120, Math.max(-60, p.change_7d)) / 100) * MODEL.growth_weight);
  const young = impliedValue({ ...p, listed_at: snapshot.as_of }, snapshot.as_of, MODEL, snapshot);
  const old = impliedValue({ ...p, listed_at: '2020-01-01' }, snapshot.as_of, MODEL, snapshot);
  assert.ok(old.maturityMult > young.maturityMult, 'older protocols score higher maturity');
  assert.ok(old.maturityMult <= 1.0 && young.maturityMult >= 0.6, 'maturity in [0.6, 1.0]');
});

test('board: 178 rows, watchlist fully covered, ranks 1..178, strictly descending', () => {
  const board = buildBoard(snapshot);
  assert.equal(board.length, 178, `board has ${board.length} rows`);
  const slugs = new Set(board.map((r) => r.slug));
  for (const s of snapshot.watchlist) assert.ok(slugs.has(s), `watchlist slug missing: ${s}`);
  board.forEach((r, i) => assert.equal(r.rank, i + 1, `rank ${i + 1}`));
  for (let i = 1; i < board.length; i++) {
    assert.ok(board[i].implied_value_usd <= board[i - 1].implied_value_usd, `row ${i + 1} outranks row ${i}`);
  }
  assert.equal(boardIssue(board, snapshot), null, boardIssue(board, snapshot) ?? 'ok');
});

test('board: above the floor the board IS the watchlist (parentProtocol is invisible)', () => {
  const board = buildBoard(snapshot);
  const slugs = new Set(board.map((r) => r.slug));
  // These pass the snapshot-visible rules but are not on the watchlist: they must stay out.
  assert.ok(!slugs.has('sentora-curator'), 'sentora-curator is not on the board');
  assert.ok(!slugs.has('circle-gateway'), 'circle-gateway is not on the board');
  assert.ok(!slugs.has('polymarket-international'), 'polymarket-international is not on the board');
  // Below-floor strict rows are all in.
  assert.ok(slugs.has('symbiotic'), 'symbiotic (watchlist) is on the board');
});

test('board: strict exclusions hold on every row', () => {
  const board = buildBoard(snapshot);
  const EXCL = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
  const VER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  const WRAP = /\b(wrapped|staked|staking)\b/i;
  for (const r of board) {
    assert.ok(isPreToken(r), `${r.slug} must be pre-token`);
    assert.ok(!EXCL.has(r.category ?? ''), `${r.slug} has excluded category ${r.category}`);
    assert.ok(!VER.test(r.name), `${r.slug} has a versioned name`);
    assert.ok(!WRAP.test(r.name), `${r.slug} has a wrapped/staked word in its name`);
    assert.equal(r.token_status, 'pre-token');
    assert.ok(r.model.category_multiple >= 0.05 && r.model.category_multiple <= 1.5, `${r.slug} multiple out of band`);
    assert.ok(r.model.chain_multiplier >= 1.0 && r.model.chain_multiplier <= 1.1, `${r.slug} chain multiplier out of band`);
  }
});

test('farmSteps: 6 steps, each 20..600 chars, category-specific action', () => {
  const board = buildBoard(snapshot);
  for (const r of board) {
    assert.equal(r.farm_steps.length, 6, `${r.slug} has ${r.farm_steps.length} steps`);
    for (const s of r.farm_steps) {
      assert.ok(s.length >= 20 && s.length <= 600, `${r.slug} step of ${s.length} chars`);
    }
  }
  const dex = board.find((r) => r.category === 'Dexs');
  assert.ok(dex.farm_steps.some((s) => /liquidity/i.test(s)), 'a DEX plan must mention liquidity');
  const lend = board.find((r) => r.category === 'Lending');
  assert.ok(lend.farm_steps.some((s) => /supply|borrow/i.test(s)), 'a lending plan must mention supply or borrow');
  const steps = farmSteps(bySlug('gauntlet'), ageDays(snapshot.as_of, bySlug('gauntlet').listed_at));
  assert.equal(steps.length, 6);
});

test('buildRadar: the page can recompute every row exactly from the shipped fields', () => {
  const { board, radar } = buildRadar(snapshot);
  for (const row of radar.rows) {
    const growthPct = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d ?? 0));
    const growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
    const age = row.age_days ?? MODEL.unknown_age_days;
    const maturityMult =
      MODEL.maturity_floor + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
    const chainMult = 1 + Math.min(Math.max(row.chains.length - 1, 0), MODEL.chain_max) * MODEL.chain_step;
    const recomputed = Math.max(
      1,
      Math.round(row.tvl_usd * row.category_multiple * growthMult * maturityMult * chainMult),
    );
    assert.equal(recomputed, row.implied_value_usd, `${row.slug}: page recompute ${recomputed} vs board ${row.implied_value_usd}`);
  }
});

test('buildRadar: data.js contract carries everything the dashboard needs', () => {
  const { board, radar } = buildRadar(snapshot);
  assert.equal(radar.model_version, 'radar-2');
  assert.equal(radar.board_size, 178);
  assert.equal(radar.watchlist_size, 40);
  assert.equal(radar.early_size, 138);
  assert.ok(radar.live_size >= 10, `live rows ${radar.live_size}`);
  assert.ok(Array.isArray(radar.comparables) && radar.comparables.length > 10, 'comparables table present');
  for (const row of radar.rows) {
    assert.ok(typeof row.category_multiple === 'number', `${row.slug} lacks category_multiple`);
    assert.ok(typeof row.chain_multiplier === 'number', `${row.slug} lacks chain_multiplier`);
    assert.ok(Array.isArray(row.farm_steps) && row.farm_steps.length === 6, `${row.slug} lacks farm_steps`);
    assert.equal(row.implied_value_usd, board[row.rank - 1].implied_value_usd, `${row.slug} implied must match board.json`);
  }
  assert.equal(radar.rows.length, board.length);
});

test('isRankable / isBoardRow: the strict rule, not the starter loose rule', () => {
  // A bridge with no token is pre-token but must not be board-rankable.
  const bridge = snapshot.protocols.find((p) => p.category === 'Bridge' && isPreToken(p));
  assert.ok(bridge, 'snapshot has a pre-token bridge');
  assert.equal(isBoardRow(bridge), false, 'bridges are not board rows');
  assert.equal(isRankable(bridge), false, 'isRankable must also refuse bridges');
  const watch = bySlug(snapshot.watchlist[0]);
  assert.equal(isBoardRow(watch), true, 'a watchlist protocol is a board row');
});
