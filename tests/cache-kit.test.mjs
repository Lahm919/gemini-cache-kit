import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { zstdCompressSync } from 'node:zlib';
import { audit, csvRows, dshEvents } from '../tools/cache-audit.mjs';
import { evidenceTail } from '../antigravity/skills/gemini-cache-agy/scripts/evidence-tail.mjs';
import { apply as applyDshCacheKit } from '../dsh/plugin/index.mjs';
import { suite } from '../tools/make-dsh-ab.mjs';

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

test('DSH cache policy plugin has one static prompt section and preserves model/profile control', () => {
  const captured=[];
  applyDshCacheKit({systemPrompt:{section: value => captured.push(value)}});
  assert.equal(captured.length,1);
  const [section]=captured;
  assert.equal(section.name,'gemini-cache-kit-policy');
  assert.equal(section.interpolate,false);
  assert.ok(Number.isFinite(section.order));
  for(const model of ['gemini-neon','gemini-neon-high','gemini-4-neon','gemini-4-neon-high','antigravity/gemini-4-hydrogen','gemini-hydrogen']) {
    assert.match(section.text({modelSelection:{model}}),/在同一任务阶段/);
  }
  for(const model of ['gemini-3-flash','claude-sonnet','deepseek-v3','']) {
    assert.equal(section.text({modelSelection:{model}}),'');
  }
  assert.equal(section.text({modelSelection:{model:'gemini-neon-high'},agent:{options:{model:'gemini-4-hydrogen'}}}),section.text({modelSelection:{model:'gemini-neon-high'}}));
  assert.equal(section.text({agent:{options:{model:'gemini-4-hydrogen-high'}}}),section.text({modelSelection:{model:'gemini-hydrogen'}}));
  assert.ok(!/fetch\(|setInterval\(|compaction|tool-result/i.test(section.text({modelSelection:{model:'gemini-neon'}})));
  const pkg=JSON.parse(readFileSync(new URL('../dsh/plugin/package.json',import.meta.url),'utf8'));
  const patch=readFileSync(new URL('../dsh/plugin/dsh.bundle.patch.yml',import.meta.url),'utf8');
  assert.equal(pkg.name,'dsh-gemini-cache-kit');
  assert.ok(pkg.dsh.bundle.patch);
  assert.ok(pkg.engines.dsh);
  assert.match(patch,/gemini-cache-kit-policy/);
  assert.match(patch,/dsh-gemini-cache-kit/);
});

test('offline benchmark is deterministic, solves its own fixtures, and targets one million prompt-replay tokens', () => {
  const a=suite(), again=suite(), alternate=suite('northstar-v2');
  assert.deepEqual(a.prompts,again.prompts);
  assert.deepEqual(a.fixtures,again.fixtures);
  assert.equal(a.prompts.length,26);
  assert.equal(Object.keys(a.fixtures).length,6);
  assert.equal(alternate.prompts.length,a.prompts.length);
  assert.notDeepEqual(alternate.prompts,a.prompts);
  let cumulativeBytes=0, replay=0, calls=0;
  for(const prompt of a.prompts){
    cumulativeBytes+=Buffer.byteLength(prompt.text);
    const count=prompt.kind==='tool'?2:1;
    replay+=cumulativeBytes*count; calls+=count;
  }
  assert.equal(calls,32);
  assert.ok(replay/4>=1_000_000 && replay/4<=1_100_000);
  for(const prompt of a.prompts.filter(x=>x.kind==='tool')){
    const [id,action,units,line]=a.checks[prompt.number];
    const path=Object.keys(a.fixtures).find(k=>a.fixtures[k].split('\n').some((row,index)=>index+1===line && row.startsWith(`${id}\t`)));
    assert.ok(path,`${prompt.number} must have an answer at its stated physical line`);
    assert.match(a.fixtures[path].split('\n')[line-1],new RegExp(`^${id}\\t${action}\\t${units}\\t`));
  }
  assert.ok(a.prompts.every(x=>!x.text.includes('token')));
});

test('Ludies audit separates the exact OpenAI-compatible request path and model alias', () => {
  const head='时间,类型,模型,输入Tokens,缓存读Tokens,输出Tokens,请求路径,RequestID';
  const data=[
    '2026-12-08 18:40:01,消耗,gemini-neon-high,10000,8500,12,/v1/chat/completions,openai',
    '2026-12-08 18:40:02,消耗,gemini-neon-high,10000,1200,12,/v1beta/models/gemini-4-neon:streamGenerateContent,google',
    '2026-12-08 18:40:03,消耗,gemini-3-flash,10000,5000,12,/v1/chat/completions,other-model'
  ];
  const input=Buffer.from([head,...data].join('\n'));
  const filtered=audit('ludies',[input],{model:'gemini-neon-high',api:'openai-completions'});
  assert.equal(filtered.apiFilter,'openai-completions');
  assert.equal(filtered.excludedApi,1);
  assert.deepEqual(filtered.groups.map(g=>[g.model,g.all.n,g.all.cachedInputPct]),[['gemini-neon-high',1,85]]);
  const native=audit('ludies',[input],{model:'gemini-neon-high',api:'genai'});
  assert.equal(native.excludedApi,1);
  assert.deepEqual(native.groups.map(g=>g.api),['genai']);
  const unknown=audit('ludies',[input],{api:'openai'});
  assert.equal(unknown.excludedApi,2);
  assert.equal(unknown.groups.length,0);
});
