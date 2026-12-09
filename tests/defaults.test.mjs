import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

test('default installation manages Antigravity; DSH legacy rules are only reported', () => {
  const root = mkdtempSync(join(tmpdir(),'cache-kit-default-test-')), dsh = join(root,'dsh'), agy = join(root,'agy');
  try {
    mkdirSync(dsh); mkdirSync(agy);
    const policy = join(dsh,'AGENTS.md'), cfg = join(agy,'config.json');
    writeFileSync(policy,'Keep this DSH rule.\n'); writeFileSync(cfg,json);
    let x = run('install',dsh,agy,['--dry-run']); assert.equal(x.status,0,x.stderr);
    assert.ok(!existsSync(join(dsh,'skills')) && !existsSync(join(agy,'plugins')));
    x = run('install',dsh,agy); assert.equal(x.status,0,x.stderr);
    let status=JSON.parse(x.stdout).clients;
    assert.equal(status.agy.defaultEnabled,true); assert.equal(status.agy.payloadMatches,true);
    assert.equal(readFileSync(policy,'utf8'),'Keep this DSH rule.\n');
    assert.ok(!x.stdout.includes('not-for-output'));
    const after=readFileSync(cfg,'utf8');
    assert.equal(after.replace(',"stable-prompt-prefix":{"enabled":true}',''),json);
    assert.ok(existsSync(join(agy,'plugins','stable-prompt-prefix','rules','AGENTS.md')));
    x=run('install',dsh,agy,['--harness','agy','--dry-run']); assert.equal(x.status,0,x.stderr);
    assert.equal(JSON.parse(x.stdout).clients.agy.plannedChanges,0);
    const skill=join(agy,'plugins','stable-prompt-prefix','skills','gemini-cache-agy','SKILL.md');
    writeFileSync(skill,'local edit');
    x=run('install',dsh,agy,['--harness','agy']); assert.notEqual(x.status,0); assert.match(x.stderr,/locally edited/);
    assert.equal(readFileSync(cfg,'utf8'),after);
    x=run('install',dsh,agy,['--harness','dsh']); assert.notEqual(x.status,0); assert.match(x.stderr,/plugin manager/);
    x=run('disable',dsh,agy,['--harness','agy']); assert.equal(x.status,0,x.stderr);
    assert.equal(readFileSync(policy,'utf8'),'Keep this DSH rule.\n');
    assert.equal(readFileSync(skill,'utf8'),'local edit');
    assert.equal(readFileSync(cfg,'utf8'),after.replace('"stable-prompt-prefix":{"enabled":true}','"stable-prompt-prefix":{"enabled":false}'));
  } finally { removeFixture(root); }
});

test('DSH v0.2 cleanup archives only exact stock content and refuses edited skills', () => {
  const root=mkdtempSync(join(tmpdir(),'cache-kit-default-test-')), dsh=join(root,'dsh'), agy=join(root,'agy');
  const source=fileURLToPath(new URL('../dsh/gemini-cache-dsh/',import.meta.url));
  try {
    for(const client of [dsh,agy]) mkdirSync(client);
    writeFileSync(join(agy,'config.json'),json);
    const skillDir=join(dsh,'skills','gemini-cache-dsh'), scripts=join(skillDir,'scripts');
    mkdirSync(scripts,{recursive:true});
    const files=['SKILL.md','scripts/evidence-tail.mjs'];
    const hashes={};
    for(const name of files){const bytes=readFileSync(join(source,name));writeFileSync(join(skillDir,name),bytes);hashes[name]=createHash('sha256').update(bytes).digest('hex');}
    writeFileSync(join(skillDir,'.gemini-cache-kit-owned'),JSON.stringify({id:'stable-prompt-prefix',files:hashes}));
    const agents=join(dsh,'AGENTS.md'), base='Preserve this other DSH instruction.\r\n';
    const defaultText=readFileSync(join(source,'DEFAULT.md'),'utf8');
    const installed=dshRules(base,defaultText,true); writeFileSync(agents,installed);
    let preview=run('disable',dsh,agy,['--harness','dsh','--dry-run']); assert.equal(preview.status,0,preview.stderr);
    let state=JSON.parse(preview.stdout).clients.dsh;
    assert.deepEqual([state.legacyRuleMatchesV020,state.legacySkill,state.plannedChanges],[true,'stock-v0.2',2]);
    assert.equal(readFileSync(agents,'utf8'),installed); assert.ok(existsSync(skillDir));
    const done=run('disable',dsh,agy,['--harness','dsh']); assert.equal(done.status,0,done.stderr);
    const saved=JSON.parse(done.stdout).clients.dsh.backup;
    assert.equal(readFileSync(agents,'utf8'),base); assert.equal(existsSync(skillDir),false);
    assert.equal(readFileSync(join(saved,'AGENTS.md'),'utf8'),installed);
    assert.equal(readFileSync(join(saved,'gemini-cache-dsh','SKILL.md'),'utf8'),readFileSync(join(source,'SKILL.md'),'utf8'));
    assert.equal(JSON.parse(run('status',dsh,agy,['--harness','dsh']).stdout).clients.dsh.legacySkill,'absent');

    const edited=join(dsh,'skills','gemini-cache-dsh'); mkdirSync(join(edited,'scripts'),{recursive:true});
    for(const name of files){const bytes=readFileSync(join(source,name));writeFileSync(join(edited,name),name==='SKILL.md'?Buffer.concat([bytes,Buffer.from('user edit')]):bytes);hashes[name]=createHash('sha256').update(bytes).digest('hex');}
    writeFileSync(join(edited,'.gemini-cache-kit-owned'),JSON.stringify({id:'stable-prompt-prefix',files:hashes}));
    const before=readFileSync(join(edited,'SKILL.md'));
    const refuse=run('disable',dsh,agy,['--harness','dsh']); assert.notEqual(refuse.status,0); assert.match(refuse.stderr,/edited, unowned or has extra files/);
    assert.deepEqual(readFileSync(join(edited,'SKILL.md')),before);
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
