import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { zstdCompressSync } from 'node:zlib';
import { audit, csvRows, dshEvents } from '../tools/cache-audit.mjs';
import { evidenceTail } from '../antigravity/skills/gemini-cache-agy/scripts/evidence-tail.mjs';

const T = Date.parse('2026-12-07T23:40:00+08:00');
const lines = rows => Buffer.from(rows.map(x => JSON.stringify(x)).join('\n') + '\n');
const usage = (t, i, r, o, name = 'gemini-4-neon', turn = 1, total = i + r + o) => ({
  type: 'assistant/message', time: t, data: { turn, usage: { inputTokens: i, cacheReadTokens: r, outputTokens: o, totalTokens: total },
    message: { content: [{ text: 'secret-tool-result' }], source: { provider: 'ludies-api', model: name,
      replayState: { response: { api: 'openai-completions', responseModel: name.replace('抗截断/', '') } } } } }
});

test('DSH sums full input, excludes seed, separates aliases, rejects mismatched usage and keeps real boundaries', () => {
  const seed = { type: 'session/end-seed', time: T + 1, data: { inherited: true } };
  const base = [ { type: 'session', isSeeded: true }, usage(T, 10000, 6000, 5), seed,
    usage(T + 2, 10000, 0, 10), usage(T + 3, 2000, 12000, 10),
    { time: T + 4, type: 'request/header', data: { reason: 'change' } }, usage(T + 5, 13000, 0, 20),
    usage(T + 6, 200, 9000, 9, '抗截断/gemini-4-hydrogen'), usage(T + 7, 2000, 12000, 10, 'gemini-4-neon', 1, 99) ];
  const buf = Buffer.concat(base.map(x => zstdCompressSync(lines([x]))));
  assert.equal([...dshEvents(buf)].length, base.length);
  const a = audit('dsh', [buf], { warmup: 1 });
  assert.equal(a.inheritedHistory, 'excluded');
  assert.equal(a.invalidUsage, 1);
  const neon = a.groups[0];
  assert.equal(neon.api, 'openai-completions');
  assert.deepEqual([neon.all.n, neon.all.hits, neon.all.fullInput, neon.all.cachedRead], [3, 1, 37000, 12000]);
  assert.equal(neon.all.shortGapHits, 1);
  assert.deepEqual([neon.afterWarmup.n, neon.afterWarmup.cachedInputPct], [2, 44.44]);
  assert.equal(a.groups[1].model, '抗截断/gemini-4-hydrogen');
  assert.equal(a.groups[1].responseModel, 'gemini-4-hydrogen');
  assert.equal(audit('dsh', [buf], { includeSeed: true }).groups[0].all.n, 4);
  assert.ok(!JSON.stringify(a).includes('secret-tool-result'));
  assert.throws(() => [...dshEvents(buf.subarray(0, -1))], /Incomplete/);
  assert.throws(() => audit('dsh', [lines(base.slice(0, 2))]), /inherited boundary/);
});

test('DSH accepts no-cache field omission and does not mark absent write as measured', () => {
  const a = usage(T + 1, 8000, 0, 500);
  delete a.data.usage.cacheReadTokens;
  const z = audit('dsh', [lines([{ type: 'session' }, a])]).groups[0].all;
  assert.deepEqual([z.n, z.cachedRead, z.fullInput], [1, 0, 8000]);
  assert.equal(z.cacheWriteRows, undefined);
});

test('Antigravity weights cache by full input, counts zero-with-body and respects the date range', () => {
  const make = (t, v = {}) => ({ type: 'PLANNER_RESPONSE', model: 'gemini-4-hydrogen', created_at: new Date(t).toISOString(), input_tokens: 4000, cache_read_tokens: 6000, output_tokens: 0, ...v });
  const rows = [make(T - 1), make(T, { content: 'private prompt' }),
    { type: 'CHECKPOINT', created_at: new Date(T + 5).toISOString() },
    make(T + 10, { input_tokens: 8000, cache_read_tokens: 0, output_tokens: 82 }),
    make(T + 20, { cache_read_tokens: null }), make(T + 30) ];
  const a = audit('agy', [lines(rows)], { from: T, to: T + 30 });
  const x = a.groups[0].all;
  assert.deepEqual([x.n, x.hits, x.cachedInputPct, x.zeroOutputWithBodyOrTools, x.shortGapSameGroupN], [2, 1, 33.33, 1, 0]);
  assert.equal(a.invalidUsage, 1);
  assert.equal(a.checkpointsInRange, 1);
  assert.ok(!JSON.stringify(a).includes('private prompt'));
});

test('Ludies CSV handles quotes, bills full input once, filters error rows and fails on conflicting duplicate IDs', () => {
  assert.deepEqual(csvRows('A,B\r\n"a\nline","b""q"\r\n'), [['A', 'B'], ['a\nline', 'b"q']]);
  assert.throws(() => csvRows('A,"no close'), /Unterminated/);
  const headers = '\uFEFF时间,类型,模型,输入Tokens,缓存读Tokens,缓存写Tokens,输出Tokens,费用,首字延迟(ms),RequestID,令牌,IP';
  const row = '2026-12-07 23:40:05,消耗,gemini-4-neon,"10,000",7000,0,70,$0.005,250,key0,"secret,token",127.0.0.1';
  const err = '2026-12-07 23:40:06,错误,gemini-4-neon,0,0,0,0,$0.00,0,error,secret,127.0.0.1';
  const one = Buffer.from([headers, row, err].join('\r\n'));
  const two = Buffer.from([headers, row].join('\n'));
  const a = audit('ludies', [one, two], { from: T });
  const x = a.groups[0].all;
  assert.deepEqual([a.duplicates, a.nonConsumption, x.n, x.fullInput, x.cachedInputPct, x.exportUsdApprox, x.ttftMsP50], [1, 1, 1, 10000, 70, 0.005, 250]);
  assert.ok(!JSON.stringify(a).match(/key0|secret|127\.0\.0\.1/));
  assert.throws(() => audit('ludies', [one, Buffer.from(two.toString().replace('7000', '6500'))]), /Conflicting/);
});

test('evidence helper keeps latest literal matches, bounds bytes, and reports a partial window', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gemini-cache-kit-test-'));
  const file = join(dir, 'tool.log');
  writeFileSync(file, 'NOT_VISIBLE old\n'.repeat(8000) + '\nNote: error_01\n' + ('[fail] ' + '汉'.repeat(1200) + '\n').repeat(9) + '[fail] last\n');
  const v = evidenceTail(file, { match: '[fail]', lines: 8 });
  assert.equal(v.tailOnly, true);
  assert.equal(v.scannedBytes, 64 * 1024);
  assert.equal(v.matchingLinesInWindow, 10);
  assert.equal(v.lines.at(-1), '[fail] last');
  assert.ok(v.omittedMatchingLines > 0 && Buffer.byteLength(JSON.stringify(v)) <= 3500);
  assert.deepEqual(evidenceTail(file, { match: 'foo.bar' }).lines, []);
  assert.throws(() => evidenceTail(file, { lines: 21 }), /Line limit/);
  // The file is a test-only fixture. Remove precisely the file and its now-empty temp directory.
  unlinkSync(file); rmdirSync(dir);
});

test('both SKILL entry points and compact tool are present; Antigravity plugin registers no hooks', () => {
  const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
  const plugin = JSON.parse(read('../antigravity/plugin.json'));
  assert.match(plugin.name, /^[a-z][a-z0-9-]+$/);
  assert.equal(plugin.$schema, 'https://antigravity.google/schemas/v1/plugin.json');
  assert.equal(plugin.hooks, undefined);
  assert.equal(read('../dsh/gemini-cache-dsh/scripts/evidence-tail.mjs'), read('../antigravity/skills/gemini-cache-agy/scripts/evidence-tail.mjs'));
  for (const [p, name] of [['../dsh/gemini-cache-dsh/SKILL.md', 'gemini-cache-dsh'], ['../antigravity/skills/gemini-cache-agy/SKILL.md', 'gemini-cache-agy']]) {
    const skill = read(p);
    assert.ok(skill.startsWith(`---\nname: ${name}\ndescription: `));
    assert.match(skill, /scripts\/evidence-tail\.mjs/);
  }
});
