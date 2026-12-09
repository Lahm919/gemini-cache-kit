import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const kit = fileURLToPath(new URL('../', import.meta.url));
const id = 'stable-prompt-prefix';
const dshId = 'gemini-cache-dsh';
const start = '<!-- gemini-cache-kit:begin -->';
const end = '<!-- gemini-cache-kit:end -->';
const owner = '.gemini-cache-kit-owned';
const payload = {
  agy: ['plugin.json', 'rules/AGENTS.md', 'skills/gemini-cache-agy/SKILL.md', 'skills/gemini-cache-agy/scripts/evidence-tail.mjs']
};
const source = { dsh: join(kit, 'dsh', dshId), agy: join(kit, 'antigravity') };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const token = /"(?:\\.|[^"\\])*"|[{}[\]:,]|[^\s{}[\]:,"]+/gy;
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = message => { throw new Error(message); };

function stat(path) {
  try { return lstatSync(path); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}
function pathUnder(root, relative, dir = false) {
  const parts = relative.split('/');
  let at = root;
  for (const [i, part] of parts.entries()) {
    if (!part || part === '.' || part === '..' || /[\\:\0]/.test(part)) fail('Unexpected install path.');
    at = join(at, part);
    const item = stat(at);
    if (!item) continue;
    if (item.isSymbolicLink() || (i < parts.length - 1 || dir ? !item.isDirectory() : !item.isFile())) fail(`Not an ordinary install path: ${at}`);
  }
  return at;
}
function read(path) { return stat(path) ? readFileSync(path) : null; }
function same(a,b) { return a === null ? b === null : b !== null && a.equals(b); }
function ownedRoot(root) {
  const st = stat(root);
  if (!st?.isDirectory() || st.isSymbolicLink()) fail(`Expected an existing client directory: ${root}`);
  return realpathSync(root);
}
function writeIfUnchanged(path, before, next) {
  if (same(before, next)) return;
  mkdirSync(dirname(path), { recursive: true });
  const temp = join(dirname(path), `.gemini-cache-kit-${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, next, { flag: 'wx', mode: 0o600 });
    if (!same(read(path), before)) fail(`Changed concurrently; no replacement made: ${path}`);
    renameSync(temp, path);
  } finally { if (stat(temp)) unlinkSync(temp); }
}

export function dshRules(previous, body, on) {
  const bom = previous.startsWith('\uFEFF') ? '\uFEFF' : '';
  previous = previous.slice(bom.length);
  const a = previous.indexOf(start), b = previous.indexOf(end);
  if ((a < 0) !== (b < 0) || a >= b && a >= 0 || a >= 0 && (a !== previous.lastIndexOf(start) || b !== previous.lastIndexOf(end))) fail('Ambiguous DSH managed rule markers.');
  const nl = previous.includes('\r\n') ? '\r\n' : '\n';
  const block = start + nl + body.trim().replace(/\r?\n/g,nl) + nl + end;
  if (a >= 0) {
    const head = previous.slice(0,a), tail = previous.slice(b+end.length);
    return bom + head + (on ? block + tail : tail.replace(/^\r?\n/,''));
  }
  return bom + (on ? previous + (!previous || previous.endsWith('\n') ? '' : nl) + block + nl : previous);
}

// Locate a direct JSON member without serializing other options, credentials or literal numbers.
function properties(raw, start) {
  let i = start;
  const get = () => {
    while (/\s/.test(raw[i] ?? '')) i++;
    token.lastIndex = i;
    const m = token.exec(raw);
    if (!m) fail('Cannot locate Antigravity plugin setting.');
    i = token.lastIndex;
    return { s: m.index, e: i, t: m[0] };
  };
  if (get().t !== '{') fail('Expected a JSON object.');
  const result = new Map();
  for (let k = get(); k.t !== '}'; k = get()) {
    const key = JSON.parse(k.t);
    if (get().t !== ':' || result.has(key)) fail('Ambiguous Antigravity config object.');
    const first = get(); let depth = first.t === '{' || first.t === '[' ? 1 : 0;
    while (depth) {
      const { t } = get();
      if (t === '{' || t === '[') depth++;
      if (t === '}' || t === ']') depth--;
    }
    result.set(key,{ s: first.s, e: i });
    const next = get();
    if (next.t === '}') return { end: next.s, result };
    if (next.t !== ',') fail('Invalid Antigravity config separator.');
  }
  return { end: i - 1, result };
}
export function agyFlag(raw, value) {
  let old;
  try { old = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { fail('Antigravity config is not readable JSON; left unchanged.'); }
  if (!obj(old) || (old.plugins !== undefined && !obj(old.plugins))) fail('Unexpected Antigravity plugins shape.');
  const entry = old.plugins?.[id];
  if (entry !== undefined && !obj(entry)) fail('Existing plugin entry has an unsupported format.');
  if (value === undefined || entry?.enabled === value) return { before: old, next: raw };
  const root = properties(raw,0), plugins = root.result.get('plugins');
  let next;
  if (!plugins) next = insert(root, 'plugins', `{${JSON.stringify(id)}:{"enabled":${value}}}`);
  else {
    const table = properties(raw, plugins.s), item = table.result.get(id);
    if (!item) next = insert(table, id, `{"enabled":${value}}`);
    else {
      const fields = properties(raw, item.s), flag = fields.result.get('enabled');
      next = flag ? raw.slice(0, flag.s) + value + raw.slice(flag.e) : insert(fields, 'enabled', String(value));
    }
  }
  function insert({ end, result }, k, v) {
    return raw.slice(0,end) + (result.size ? ',' : '') + JSON.stringify(k) + ':' + v + raw.slice(end);
  }
  if (JSON.parse(next.replace(/^\uFEFF/, '')).plugins?.[id]?.enabled !== value) fail('Failed to validate the scoped plugin update.');
  return { before: old, next };
}

const legacySkillFiles = ['SKILL.md', 'scripts/evidence-tail.mjs'];

function legacySkill(root) {
  const rel = `skills/${dshId}`;
  const dir = pathUnder(root, rel, true);
  if (!stat(dir)) return { state: 'absent' };
  const scripts = pathUnder(root, `${rel}/scripts`, true);
  const receipt = read(pathUnder(root, `${rel}/${owner}`));
  if (!receipt || !stat(scripts) || readdirSync(dir).sort().join('|') !== `${owner}|SKILL.md|scripts` ||
      readdirSync(scripts).join('|') !== 'evidence-tail.mjs') return { state: 'unverified' };
  let prior;
  try { prior = JSON.parse(receipt.toString('utf8')); } catch { return { state: 'unverified' }; }
  if (prior?.id !== id || !obj(prior.files) || Object.keys(prior.files).length !== legacySkillFiles.length) return { state: 'unverified' };
  for (const name of legacySkillFiles) {
    const bytes = read(pathUnder(root, `${rel}/${name}`));
    const stock = readFileSync(join(source.dsh,name),'utf8').replaceAll('\r\n','\n');
    if (!bytes || digest(bytes) !== prior.files[name] || !bytes.equals(Buffer.from(bytes.toString('utf8'))) ||
        bytes.toString('utf8').replaceAll('\r\n','\n') !== stock) return { state: 'unverified' };
  }
  return { state: 'stock-v0.2', dir };
}

function archiveDshLegacy(root, rule, skill) {
  if (skill.dir && realpathSync(skill.dir) !== skill.dir) fail('Refusing a redirected legacy skill directory.');
  const backup = pathUnder(root, `.backups/gemini-cache-kit-v020-${randomUUID()}`, true);
  const parent = dirname(backup);
  if (!stat(parent)) mkdirSync(parent);
  if (realpathSync(parent) !== parent) fail('Refusing a redirected legacy backup directory.');
  mkdirSync(backup);
  if (rule) writeFileSync(join(backup,'AGENTS.md'), rule[1], {flag: 'wx', mode: 0o600});
  if (skill.dir) {
    if (legacySkill(root).dir !== skill.dir || realpathSync(backup) !== backup) fail('Legacy skill or backup changed during cleanup.');
    renameSync(skill.dir,join(backup,dshId));
  }
  if (rule) writeIfUnchanged(...rule);
  return backup;
}

function plan(which, root, action) {
  const planned = [];
  const add = (path, prev, next) => planned.push([path, prev, Buffer.from(next)]);
  const mode = action === 'install' ? true : action === 'disable' ? false : undefined;
  const where = pathUnder(root, which === 'dsh' ? 'AGENTS.md' : 'config.json');
  const scope = read(where);
  const input = scope?.toString('utf8') ?? '';
  if (scope && !scope.equals(Buffer.from(input))) fail('Client file is not UTF-8; left unchanged.');
  if (which === 'dsh') {
    const legacy = readFileSync(join(source.dsh,'DEFAULT.md'),'utf8');
    const inactive = dshRules(input,legacy,false);
    const legacyRulePresent = inactive !== input;
    const legacyRuleMatchesV020 = legacyRulePresent && dshRules(input,legacy,true) === input;
    const skill = legacySkill(root);
    const status = { root, legacyRulePresent, legacyRuleMatchesV020, legacySkill: skill.state };
    if (mode !== false) return { planned, status };
    if (legacyRulePresent && !legacyRuleMatchesV020) fail('The legacy DSH rule was edited; review and back up AGENTS.md instead.');
    if (skill.state === 'unverified') fail('The legacy DSH skill was edited, unowned or has extra files; review and back it up instead.');
    if (legacyRulePresent) add(where,scope,inactive);
    const moves = skill.dir ? 1 : 0;
    return { planned, status, moves, apply: planned.length || moves ? () => archiveDshLegacy(root, planned[0], skill) : undefined };
  }

  const rel = `plugins/${id}`;
  const dest = pathUnder(root, rel, true);
  const marker = pathUnder(root, `${rel}/${owner}`);
  const stamp = read(marker);
  if (!scope) fail('Antigravity config.json is missing; configure the app first.');
  const status = { root, managed: Boolean(stamp), payloadMatches: false, defaultEnabled: false };
  let prior = {};
  if (stamp) {
    try { prior = JSON.parse(stamp.toString()); } catch { fail('Invalid installed payload receipt.'); }
    if (prior.id !== id || !obj(prior.files)) fail('Unrecognized installed payload receipt.');
  } else if (stat(dest) && mode !== undefined) fail(`Refusing to adopt an unmanaged existing directory: ${dest}`);
  const now = {}, match = [];
  for (const name of payload.agy) {
    const path = pathUnder(root, `${rel}/${name}`);
    const before = read(path), bytes = readFileSync(join(source.agy, name));
    now[name] = digest(bytes);
    match.push(before !== null && same(before,bytes));
    if (mode === true) {
      if (before && !match.at(-1) && prior.files?.[name] !== digest(before)) fail(`Refusing to overwrite a locally edited file: ${path}`);
      add(path,before,bytes);
    }
  }
  status.payloadMatches = match.every(Boolean);
  if (mode === true) add(marker,stamp,JSON.stringify({ id, files: now },null,2) + '\n');
  const { before, next } = agyFlag(input,mode);
  const registered = before.plugins?.[id];
  status.defaultEnabled = registered?.enabled === true;
  status.registered = registered !== undefined;
  if (registered !== undefined && !stamp && mode !== undefined) fail('Refusing to alter an unmanaged Antigravity registration.');
  if (mode === true || mode === false && stamp && registered !== undefined) add(where,scope,next);
  return { planned, status };
}

function main(args) {
  const [action = 'status', ...tail] = args;
  if (args.includes('--help')) {
    console.log('node tools/install-defaults.mjs install|status|disable [--harness dsh|agy|both] [--dsh-home DIR] [--agy-config DIR] [--dry-run]');
    console.log('DSH: install via Desktop Plugin Manager; status/disable here only check/archive v0.2 rules and skill.');
    return;
  }
  if (!['install','status','disable'].includes(action)) fail('Choose install, status or disable.');
  let dryRun = false;
  const opt = {};
  for (let i = 0; i < tail.length; i++) {
    const k = tail[i];
    if (k === '--dry-run') dryRun = true;
    else if (['--harness','--dsh-home','--agy-config'].includes(k) && tail[i+1] && !tail[i+1].startsWith('--')) opt[k.slice(2)] = tail[++i];
    else fail('Unknown or incomplete install option.');
  }
  const harness = opt.harness ?? (action === 'install' ? 'agy' : 'both');
  if (!['dsh','agy','both'].includes(harness)) fail('Choose dsh, agy or both.');
  if (action === 'install' && harness !== 'agy') fail('Install the DSH tarball via the DSH plugin manager; this command no longer adds DSH rules.');
  const desktop = process.env.APPDATA ? join(process.env.APPDATA,'dsh-desktop','harness') : '';
  const roots = {
    dsh: opt['dsh-home'] ?? (desktop && stat(join(desktop,'profiles','desktop','cordis.patch.yml')) ? desktop : process.env.DSH_HOME || join(homedir(),'.dsh')),
    agy: opt['agy-config'] ?? join(homedir(),'.gemini','config')
  };
  const which = harness === 'both' ? ['dsh','agy'] : [harness];
  const phases = which.map(k => [k, ownedRoot(resolve(roots[k]))]);
  const plans = phases.map(([k, root]) => [k,plan(k,root,action)]);
  const backups = {};
  if (!dryRun && action !== 'status') for (const [k,x] of plans) {
    if (x.apply) backups[k] = x.apply();
    else for (const update of x.planned) writeIfUnchanged(...update);
  }
  console.log(JSON.stringify({ action, dryRun, clients: Object.fromEntries(phases.map(([k,root],i) => {
    const item = plans[i][1];
    return [k, dryRun ? { ...item.status, plannedChanges: item.planned.filter(([,a,b]) => !same(a,b)).length + (item.moves ?? 0) }
      : { ...plan(k,root,'status').status, ...(backups[k] ? { backup: backups[k] } : {}) }];
  })) }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (e) { console.error(`cache-defaults: ${e.code ?? e.message}`); process.exitCode = 1; }
}
