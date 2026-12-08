import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, symlinkSync, lstatSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { agyFlag, dshRules } from '../tools/install-defaults.mjs';
import { check } from '../tools/check-direct.mjs';
import { audit } from '../tools/cache-audit.mjs';

function removeFixture(root) {
  const rel = relative(realpathSync(tmpdir()),realpathSync(root));
  assert.ok(/^cache-kit-(?:default|path)-test-[a-z0-9]+$/i.test(rel) && !rel.includes(sep) && !lstatSync(root).isSymbolicLink());
  rmSync(root,{recursive:true,force:true});
}

const cli = fileURLToPath(new URL('../tools/install-defaults.mjs', import.meta.url));
const run = (action, dsh, agy, args = []) => spawnSync(process.execPath,[cli,action,'--dsh-home',dsh,'--agy-config',agy,...args], { encoding: 'utf8' });
const json = '{"gateway":{"url":"https://api.ludies.best/","wireProtocol":"openai","opaque":"not-for-output"},"plugins":{"unrelated":{"enabled":false,"array":[{},":,}"]}},"large":9007199254740993}\n';

test('scope JSON patch preserves unrelated bytes, key names and literal numbers', () => {
  const inserted = agyFlag('\uFEFF' + json, true).next;
  assert.equal(inserted.replace(',"stable-prompt-prefix":{"enabled":true}',''), '\uFEFF' + json);
  assert.equal(agyFlag(inserted,true).next, inserted);
  assert.equal(agyFlag(inserted,false).next,inserted.replace('"stable-prompt-prefix":{"enabled":true}','"stable-prompt-prefix":{"enabled":false}'));
  for (const raw of ['{}','{"plugins":{}}','{"plugins":{"stable-prompt-prefix":{"unknown":[1,{}]}}}']) {
    assert.equal(JSON.parse(agyFlag(raw,true).next).plugins['stable-prompt-prefix'].enabled,true);
  }
  assert.throws(()=>agyFlag('{"plugins":{"stable-prompt-prefix":true}}',true),/unsupported/);
  assert.throws(()=>agyFlag('{"plugins":[],"a":1}',true),/shape/);
  assert.throws(()=>agyFlag('{"plugins":{"x":2,"x":1}}',true),/Ambiguous/);
});

test('DSH user text and CRLF survive enable, upgrade, disable; duplicate markers fail closed', () => {
  const existing = '\uFEFFKeep this user rule.\r\n';
  const on = dshRules(existing,'Demo\nBody',true);
  assert.ok(on.startsWith(existing));
  assert.ok(on.includes('Demo\r\nBody'));
  assert.equal(dshRules(on,'Demo\nBody',true),on);
  assert.equal(dshRules(on,'v3',false),existing);
  assert.throws(()=>dshRules(existing+'<!-- gemini-cache-kit:end -->','v3',true),/Ambiguous/);
});

test('default installation dry-run, idempotent enable, rollback and preserving edited file', () => {
  const root = mkdtempSync(join(tmpdir(),'cache-kit-default-test-')), dsh = join(root,'dsh'), agy = join(root,'agy');
  try {
    mkdirSync(dsh); mkdirSync(agy);
    const policy = join(dsh,'AGENTS.md'), cfg = join(agy,'config.json');
    writeFileSync(policy,'Keep this rule.\n'); writeFileSync(cfg,json);
    let x = run('install',dsh,agy,['--dry-run']); assert.equal(x.status,0,x.stderr);
    assert.ok(!existsSync(join(dsh,'skills')) && !existsSync(join(agy,'plugins')));
    x = run('install',dsh,agy); assert.equal(x.status,0,x.stderr);
    const status=JSON.parse(x.stdout).clients;
    assert.ok(status.dsh.defaultEnabled && status.dsh.policyMatches && status.agy.defaultEnabled && status.agy.payloadMatches);
    assert.ok(!x.stdout.includes('not-for-output'));
    const after=readFileSync(cfg,'utf8');
    assert.equal(after.replace(',"stable-prompt-prefix":{"enabled":true}',''),json);
    assert.ok(existsSync(join(agy,'plugins','stable-prompt-prefix','rules','AGENTS.md')));
    x=run('install',dsh,agy,['--dry-run']); assert.equal(x.status,0,x.stderr);
    assert.equal(JSON.parse(x.stdout).clients.dsh.plannedChanges+JSON.parse(x.stdout).clients.agy.plannedChanges,0);
    const skill=join(dsh,'skills','gemini-cache-dsh','SKILL.md'); writeFileSync(skill,'local edit');
    x=run('install',dsh,agy); assert.notEqual(x.status,0); assert.match(x.stderr,/locally edited/);
    assert.equal(readFileSync(cfg,'utf8'),after);
    x=run('disable',dsh,agy); assert.equal(x.status,0,x.stderr);
    assert.equal(readFileSync(policy,'utf8'),'Keep this rule.\n');
    assert.equal(readFileSync(skill,'utf8'),'local edit');
    assert.equal(readFileSync(cfg,'utf8'),after.replace('"stable-prompt-prefix":{"enabled":true}','"stable-prompt-prefix":{"enabled":false}'));
  } finally { removeFixture(root); }
});

test('installer will not adopt an unmanaged or redirected plugin directory', () => {
  const root=mkdtempSync(join(tmpdir(),'cache-kit-path-test-')), dsh=join(root,'dsh'), agy=join(root,'agy'), outside=join(root,'sentinel');
  try {
    mkdirSync(dsh); mkdirSync(agy); mkdirSync(outside); writeFileSync(join(agy,'config.json'),json);
    symlinkSync(outside,join(agy,'plugins'),process.platform==='win32'?'junction':'dir');
    const r=run('install',dsh,agy);
    assert.notEqual(r.status,0); assert.match(r.stderr,/ordinary install path/);
    assert.ok(!existsSync(join(dsh,'AGENTS.md')) && !existsSync(join(outside,'stable-prompt-prefix')));
  } finally { removeFixture(root); }
});

test('direct check is read-only, classifies native and exposes no raw endpoint or secrets', () => {
  const switchDoc={state:'read', value:{apps:{agy:{mode:'direct',other:'sensitive'}}}};
  const gateway=(url,wireProtocol)=>({state:'read',value:{gateway:{url,wireProtocol,key:'fakeSecret'}}});
  const r=check(gateway('https://api.ludies.best/','openai'),switchDoc);
  assert.equal(r.localConfigMatchesLudiesOpenAIDirect,true);
  assert.equal(r.actualRequestVerified,false);
  assert.equal(check(gateway('https://api.ludies.best/','genai'),switchDoc).localConfigMatchesLudiesOpenAIDirect,false);
  assert.equal(check(gateway('https://api.ludies.best.evil.invalid/?x=private','openai'),switchDoc).endpoint,'other');
  assert.equal(check(gateway('http://127.0.0.1:9001/', 'openai'),switchDoc).endpoint,'local');
  assert.ok(!JSON.stringify(r).match(/sensitive|fakeSecret/));
});

test('billing counts repeated zero rows without treating long-gap reads as misses', () => {
  const header='时间,类型,模型,输入Tokens,缓存读Tokens,输出Tokens,费用,RequestID';
  const make=(t,i,c,o,usd,id)=>`2026-12-08 ${t},消耗,gemini-4-neon,${i},${c},${o},$${usd},${id}`;
  const lines=['02:01:20','02:01:40','02:02:02'].map((t,i)=>make(t,18479,0,0,'0.0360','z'+i));
  lines.push(make('02:03:00',18479,0,4,'0.04','reply'),make('02:33:00',22000,17000,5,'0.01','resume'));
  const {all}=audit('ludies',[Buffer.from([header,...lines].join('\n'))]).groups[0];
  assert.deepEqual([all.n,all.hits,all.billedZeroOutputRows,all.billedZeroOutputUsdApprox,all.longestRepeatedZeroReadAndOutputSameInputRun,all.longGap20mSameGroupN,all.longGap20mHits],[5,1,3,0.108,3,1,1]);
});
