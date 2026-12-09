import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';
import { StringDecoder } from 'node:string_decoder';

const MAG = 0xfd2fb528;
const LIMIT = 128 * 1024 * 1024;
const target = /(?:^|\/)gemini-(?:4-)?(?:neon|hydrogen)(?:$|-[a-z\d-]+$)/i;
const num = v => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const pct = (a, b) => b ? Math.round(10000 * a / b) / 100 : null;
const iso = t => new Date(t).toISOString();
const text = buf => buf.toString('utf8').replace(/^\uFEFF/, '');

function fail(message) { throw new Error(message); }
function boundedRead(file) {
  const st = statSync(file);
  if (!st.isFile() || st.size > LIMIT) fail('Expected a local regular file of at most 128 MiB.');
  return readFileSync(file);
}
function time(value) {
  const t = typeof value === 'number' ? value :
    typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(t) && Math.abs(t) <= 8.64e15 ? t : NaN;
}
function* jsonLines(data) {
  for (const [i, line] of data.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try { yield JSON.parse(line); } catch { fail(`Invalid JSONL at line ${i + 1}.`); }
  }
}

// DSH V4 appends complete Zstd frames. Node's one-shot decoder expects one frame.
export function* dshEvents(buf) {
  if (buf.length < 4 || buf.readUInt32LE(0) !== MAG) { yield* jsonLines(text(buf)); return; }
  let carry = '';
  const decode = new StringDecoder('utf8');
  let expanded = 0;
  for (let i = 0; i < buf.length;) {
    let j = i + 4;
    const valid = n => { if (n > buf.length) fail('Incomplete DSH Zstd frame; use a stable snapshot.'); };
    valid(j + 1);
    if (buf.readUInt32LE(i) !== MAG) fail('Unexpected DSH Zstd frame boundary.');
    const d = buf[j++], single = (d >> 5) & 1;
    j += (single ? 0 : 1) + [0, 1, 2, 4][d & 3] + [single, 2, 4, 8][d >> 6];
    for (;;) {
      valid(j + 3);
      const h = buf.readUIntLE(j, 3), type = (h >> 1) & 3;
      if (type === 3) fail('Invalid DSH Zstd block type.');
      j += 3 + (type === 1 ? 1 : h >>> 3);
      if (h & 1) break;
    }
    if (d & 4) j += 4;
    valid(j);
    const plain = zstdDecompressSync(buf.subarray(i, j), { maxOutputLength: LIMIT });
    expanded += plain.length;
    if (expanded > 512 * 1024 * 1024) fail('DSH input expands beyond the 512 MiB audit limit.');
    let part = carry + decode.write(plain);
    if (i === 0) part = part.replace(/^\uFEFF/, '');
    const end = part.lastIndexOf('\n');
    if (end >= 0) yield* jsonLines(part.slice(0, end));
    carry = part.slice(end + 1);
    i = j;
  }
  carry += decode.end();
  if (carry.trim()) yield* jsonLines(carry);
}

export function csvRows(data) {
  const rows = []; let row = [], field = '', quoted = false, closed = false;
  const fieldDone = () => { row.push(field); field = ''; closed = false; };
  const rowDone = () => { fieldDone(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < data.length; i++) {
    const c = data[i];
    if (quoted) {
      if (c === '"' && data[i + 1] === '"') { field += c; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else field += c;
    } else if (c === ',') fieldDone();
    else if (c === '\n' || c === '\r') { rowDone(); if (c === '\r' && data[i + 1] === '\n') i++; }
    else if (c === '"' && !field && !closed) quoted = true;
    else if (closed || c === '"') fail('Malformed CSV quoting.');
    else field += c;
  }
  if (quoted) fail('Unterminated CSV field.');
  rowDone();
  return rows;
}

function collectDsh(buf, includeSeed, scope, shape) {
  const result = []; let boundary = 0, order = 0, seedBoundary = false, header;
  for (const x of dshEvents(buf)) {
    const d = x.data ?? {};
    if (x.type === 'session') { header = x; continue; }
    if (x.type === 'session/end-seed' && d.inherited === true) {
      seedBoundary = true;
      if (!includeSeed) result.length = 0;
      boundary++;
    }
    if (['request/header', 'system/message', 'developer/message', 'compaction/prune'].includes(x.type)) boundary++;
    if (x.type !== 'assistant/message') continue;
    order++;
    const s = d.message?.source, v = s?.replayState?.response;
    const model = s?.model ?? v?.model;
    if (!target.test(model ?? '')) continue;
    const t = time(x.time);
    if (!scope(t)) continue;
    const u = d.usage ?? {}, r = u.cacheReadTokens ?? 0, i = u.inputTokens, o = u.outputTokens;
    const w = u.cacheWriteTokens ?? u.cacheCreationTokens ?? 0;
    let full = NaN;
    if ([i, r, o, w, u.totalTokens].every(num)) {
      if (u.totalTokens === i + r + w + o) full = i + r + w;
      else if (w > 0 && u.totalTokens === i + r + o) full = i + r;
    }
    result.push({ t, model, provider: s?.provider ?? v?.provider, api: v?.api, responseModel: v?.responseModel,
      full, r, o, w: u.cacheWriteTokens ?? u.cacheCreationTokens ?? null, turn: d.turn, boundary, order });
  }
  if (!header) fail('Expected a DSH V4 session header.');
  if (!includeSeed && header.isSeeded && !seedBoundary) fail('Seeded DSH session has no inherited boundary; use --include-seed or a complete snapshot.');
  shape.inheritedHistory = includeSeed ? 'included' : seedBoundary ? 'excluded' : 'not detected';
  return result;
}

function collectAgy(buf, scope, shape) {
  const result = []; let boundary = 0, order = 0;
  shape.checkpointsInRange = 0;
  for (const x of jsonLines(text(buf))) {
    const t = time(x.created_at);
    if (x.type === 'CHECKPOINT') { boundary++; if (scope(t)) shape.checkpointsInRange++; }
    if (x.type !== 'PLANNER_RESPONSE') continue;
    order++;
    if (!target.test(x.model ?? '') || !scope(t)) continue;
    const i = x.input_tokens, r = x.cache_read_tokens, o = x.output_tokens;
    result.push({ t, model: x.model, full: num(i) && num(r) ? i + r : NaN, r, o, w: null, boundary, order,
      content: Boolean(x.content || x.thinking || x.tool_calls?.length) });
  }
  return result;
}

function collectLudies(buffers, scope, shape) {
  const seen = new Map(), result = [];
  shape.duplicates = 0; shape.nonConsumption = 0; shape.withoutRequestId = 0;
  const integer = v => /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(v ?? '') ? Number(v.replace(/,/g, '')) : NaN;
  for (const buf of buffers) {
    const rows = csvRows(text(buf));
    if (!rows.length) continue;
    const headers = rows.shift().map(x => x.trim());
    const need = ['时间', '类型', '模型', '输入Tokens', '缓存读Tokens', '输出Tokens'];
    if (!need.every(h => headers.includes(h))) fail('Expected a Ludies Chinese CSV export with time, type, model, input, cache-read and output columns.');
    for (const fields of rows) {
      if (fields.length !== headers.length) fail('Ludies CSV row has a different column count.');
      const m = Object.fromEntries(headers.map((k, i) => [k, fields[i].trim()]));
      const t = time(m.时间.replace(' ', 'T') + '+08:00'); // this export displays China local time
      if (!target.test(m.模型) || !scope(t)) continue;
      if (m.类型 !== '消耗') { shape.nonConsumption++; continue; }
      const rawRoute = m.请求路径 ?? '';
      const api = rawRoute === '/v1/chat/completions' ? 'openai-completions' :
        /^\/v1(?:beta)?\/models\/[a-z\d-]+:streamGenerateContent$/i.test(rawRoute) ? 'genai' : undefined;
      const usd = /^\$\d+(?:\.\d+)?$/.test(m.费用 ?? '') ? Number(m.费用.slice(1)) : null;
      const row = { t, model: m.模型, api, full: integer(m.输入Tokens), r: integer(m.缓存读Tokens),
        o: integer(m.输出Tokens), w: Number.isNaN(integer(m.缓存写Tokens)) ? null : integer(m.缓存写Tokens),
        usd, ttft: integer(m['首字延迟(ms)']) };
      if (m.RequestID) {
        const key = JSON.stringify(row);
        if (seen.has(m.RequestID)) {
          if (seen.get(m.RequestID) !== key) fail('Conflicting Ludies rows for one RequestID; export again instead of combining.');
          shape.duplicates++; continue;
        }
        seen.set(m.RequestID, key);
      } else shape.withoutRequestId++;
      result.push(row);
    }
  }
  return result;
}

function report(rows) {
  let tokens = 0, read = 0, out = 0, hits = 0, zero = 0, textWithZero = 0, adjacent = 0, adjacentHits = 0;
  let write = 0, writeRows = 0, usd = 0, usdRows = 0;
  let longGap = 0, longGapHits = 0, repeatedZeroRun = 0, longestRepeatedZeroRun = 0, zeroBilled = 0, zeroBilledUsd = 0;
  const ttft = [];
  for (const [i, x] of rows.entries()) {
    tokens += x.full; read += x.r; out += x.o; hits += +(x.r > 0); zero += +(x.o === 0);
    textWithZero += +(x.o === 0 && x.content === true);
    if (num(x.w)) { write += x.w; writeRows++; }
    if (Number.isFinite(x.usd)) {
      usd += x.usd; usdRows++;
      if (x.o === 0 && x.usd > 0) { zeroBilled++; zeroBilledUsd += x.usd; }
    }
    if (num(x.ttft) && x.ttft > 0) ttft.push(x.ttft);
    const prev = rows[i - 1];
    const nextStep = prev && prev.boundary === x.boundary && (x.order === undefined || prev.order + 1 === x.order);
    if (nextStep && x.t - prev.t <= 60000 && prev.turn === x.turn) { adjacent++; adjacentHits += +(x.r > 0); }
    if (nextStep && x.t - prev.t >= 20 * 60000) { longGap++; longGapHits += +(x.r > 0); }
    // Equal totals are a triage signal, not a proof of identical payloads, retries, or empty content.
    if (x.o === 0 && x.r === 0 && x.content !== true) {
      repeatedZeroRun = nextStep && x.t - prev.t <= 5 * 60000 && prev.full === x.full ? repeatedZeroRun + 1 : 1;
      longestRepeatedZeroRun = Math.max(longestRepeatedZeroRun, repeatedZeroRun);
    } else repeatedZeroRun = 0;
  }
  ttft.sort((a, b) => a - b);
  const at = p => ttft.length ? ttft[Math.ceil(ttft.length * p) - 1] : null;
  return { n: rows.length, hits, requestHitPct: pct(hits, rows.length), fullInput: tokens, cachedRead: read,
    cachedInputPct: pct(read, tokens), inputNotReadFromCache: tokens - read, outputReported: out,
    zeroOutputReported: zero, ...(textWithZero ? { zeroOutputWithBodyOrTools: textWithZero } : {}),
    ...(writeRows ? { cacheWriteReported: write, cacheWriteRows: writeRows } : {}),
    ...(usdRows ? { exportUsdApprox: +usd.toFixed(6), costRows: usdRows, billedZeroOutputRows: zeroBilled,
      billedZeroOutputUsdApprox: +zeroBilledUsd.toFixed(6) } : {}),
    ...(longestRepeatedZeroRun > 1 ? { longestRepeatedZeroReadAndOutputSameInputRun: longestRepeatedZeroRun } : {}),
    longGap20mSameGroupN: longGap, longGap20mHits: longGapHits,
    ...(ttft.length ? { ttftMsP50: at(.50), ttftMsP95: at(.95), ttftRows: ttft.length } : {}),
    shortGapSameGroupN: adjacent, shortGapHits: adjacentHits, firstUTC: rows.length ? iso(rows[0].t) : null,
    lastUTC: rows.length ? iso(rows.at(-1).t) : null };
}

export function audit(source, buffers, opts = {}) {
  const { includeSeed = false, from = -Infinity, to = Infinity, warmup = 0, model, api } = opts;
  const shape = {}; let invalidTimes = 0;
  const scope = t => Number.isFinite(t) ? t >= from && t < to : (invalidTimes++, false);
  if (source !== 'ludies' && buffers.length !== 1) fail('Supply exactly one DSH session or Antigravity transcript per command.');
  const rows = source === 'dsh' ? collectDsh(buffers[0], includeSeed, scope, shape) :
    source === 'agy' ? collectAgy(buffers[0], scope, shape) : collectLudies(buffers, scope, shape);
  let invalidUsage = 0, excludedApi = 0;
  const groups = new Map();
  for (const x of rows.sort((a, b) => a.t - b.t)) {
    if (model && x.model !== model) continue;
    if (api && x.api !== api) { excludedApi++; continue; }
    if (![x.full, x.r, x.o].every(num) || !x.full || x.r > x.full) { invalidUsage++; continue; }
    // Values here are only model/provider IDs and wire labels; do not emit request IDs, IPs or prompt bodies.
    const label = { model: x.model, provider: x.provider, responseModel: x.responseModel, api: x.api };
    const k = JSON.stringify(label);
    if (!groups.has(k)) groups.set(k, { label, rows: [] });
    groups.get(k).rows.push(x);
  }
  return { source, ...shape, invalidTimes, invalidUsage, ...(api ? { apiFilter: api, excludedApi } : {}), warmupExcludedPerGroup: warmup,
    groups: Array.from(groups.values(), v => ({ ...v.label, all: report(v.rows),
      ...(warmup ? { afterWarmup: report(v.rows.slice(warmup)) } : {}) })) };
}

function main(args) {
  const [source, ...tail] = args;
  if (args.includes('--help') || !source) {
    console.log('node tools/cache-audit.mjs dsh|agy|ludies FILE [FILE...] [--from ISO] [--to ISO, exclusive] [--model EXACT] [--api openai-completions|genai] [--warmup N] [--include-seed]\nDSH: session.v4.jsonl.zstd or JSONL; AGY: transcript_full.jsonl; Ludies: Chinese CSV, times UTC+08. Output timestamps UTC.');
    return;
  }
  if (!['dsh', 'agy', 'ludies'].includes(source)) fail('Choose dsh, agy, or ludies.');
  const paths = [], opts = {};
  for (let i = 0; i < tail.length; i++) {
    const k = tail[i];
    if (k === '--include-seed' && source === 'dsh') opts.includeSeed = true;
    else if (['--from', '--to', '--model', '--api', '--warmup'].includes(k)) {
      const value = tail[++i]; if (!value || value.startsWith('--')) fail(`Missing ${k} value.`);
      const key = k.slice(2);
      opts[key] = ['model','api'].includes(key) ? value : key === 'warmup' ? Number(value) : time(value);
      if (key === 'api' && (source !== 'ludies' || !['openai-completions','genai'].includes(value))) fail('--api requires Ludies with a known wire label.');
      if (key === 'warmup' && (!/^\d+$/.test(value) || !num(opts[key]))) fail('Warm-up must be a nonnegative integer.');
      if ((key === 'from' || key === 'to') && !Number.isFinite(opts[key])) fail('Use ISO times with Z or an offset such as +08:00.');
    } else if (k.startsWith('--')) fail('Unknown option.');
    else paths.push(k);
  }
  if (!paths.length || (opts.from ?? -Infinity) >= (opts.to ?? Infinity)) fail('Supply a file and a valid time window.');
  const result = audit(source, paths.map(boundedRead), opts);
  console.log(JSON.stringify(result, null, 2));
  if (!result.groups.length) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(`cache-audit: ${error.message}`); process.exitCode = 1; }
}