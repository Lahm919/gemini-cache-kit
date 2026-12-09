import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const depots = ['Alder', 'Bayview', 'Cedar', 'Dover', 'Elmhurst', 'Fairbank'];
const products = ['architectural samples', 'printed catalogs', 'repair brackets', 'ceramic tiles',
  'fabric swatches', 'store displays', 'reference binders', 'lighting housings'];
const containers = ['foam case', 'sealed carton', 'stackable tote', 'rigid crate'];
const exceptions = ['broken seal', 'unreadable label', 'damaged corner', 'missing receipt', 'packing mismatch'];
const desks = ['dispatch', 'receiving', 'quality', 'inventory', 'returns', 'transport'];
const hold = ['reserve', 'inspect', 'release', 'transfer', 'hold'];
const digest = text => createHash('sha256').update(text).digest('hex');
const seq = n => String(n).padStart(2, '0');

export function suite(seed = 'northstar-v1') {
  if (!/^[a-z][a-z0-9-]{2,31}$/.test(seed)) throw new Error('Use a 3–32 character lowercase ASCII seed.');
  const prompts = [], fixtures = {}, checks = {};
  const rnd = (key,i) => Number.parseInt(digest(`${seed}:${key}:${i}`).slice(0,8),16);
  const rows = depots.map((depot,d) => Array.from({length: 72}, (_,i) => {
    const n = 72*d+i+1, id = `RC-${String(n).padStart(4,'0')}`;
    const product = products[rnd(id,0)%products.length], container = containers[rnd(id,1)%containers.length];
    const desk = desks[rnd(id,2)%desks.length], issue = exceptions[rnd(id,3)%exceptions.length];
    const minutes = [15,20,30,45,60,75,90,120][rnd(id,4)%8], limit = 8+rnd(id,5)%43;
    const stage = ['shaded rack', 'inbound lane', 'marked bay', 'covered shelf'][rnd(id,6)%4];
    const detail = [
      `Keep this shipment on the ${stage} until a reviewer files a note. The audit record must keep the original tracking slip and the inspection time.`,
      `During an ordinary shift, put the parcel on the ${stage}. Keep the original handoff sheet with the timestamp so the reviewing team can reconcile it.`,
      `Use the ${stage} while a supervisor checks the packaging. Keep the signed handoff slip, and record when responsibility passed to the next desk.`,
      `Stage the shipment on the ${stage}. If the intake record gets corrected later, retain both the original receipt and the signed correction.`
    ][rnd(id,7)%4];
    return { id, desk, minutes, limit, issue, text: `${id} | ${depot} handles ${product} in a ${container}. ` +
      `Maximum batch: ${limit} units. A ${issue} requires notification to the ${desk} desk within ${minutes} minutes. ${detail}` };
  }));
  const add = (kind, text, answer = []) => {
    const number = seq(prompts.length+1);
    const file = `prompts/${number}.txt`;
    prompts.push({ number, kind, file, text: `${text}\n` });
    checks[number] = answer;
  };
  for (const [d,list] of rows.entries()) {
    const sample = list[6+d*7];
    add('annex', `Northstar reference packet ${seed} / annex ${d+1}: ${depots[d]}. This is entirely fictional data.\n` +
      `Use this annex and prior turns in this conversation for later reference questions. Do not use filesystem or network tools for this message.\n\n` +
      list.map(r => r.text).join('\n') + `\n\nReceipt check: For ${sample.id}, give its desk and response deadline in minutes. Reply with just the record ID, desk and minutes.`,
      [sample.id,sample.desk,sample.minutes]);
  }
  // These are genuine tool-use turns: the answer exists only in the named local fixture.
  const toolTurns = [9,12,15,18,21,24];
  for (let i=7; i<=26; i++) {
    const d = toolTurns.indexOf(i);
    if (d >= 0) {
      const name = `fixtures/${depots[d].toLowerCase()}-shift.tsv`;
      const incident = `CASE-${String(18000 + rnd(depots[d],12345) % 70000)}`;
      const line = 55 + rnd(incident,0)%165, action = hold[rnd(incident,1)%hold.length], units = 10+rnd(incident,2)%60;
      const log = Array.from({length: 310}, (_,index) => {
        if (index+2 === line) return `${incident}\t${action}\t${units}\tSupervisor report confirmed the recorded state after the routine label review.`;
        const key = `${depots[d]}:${index}`, status = hold[rnd(key,0)%hold.length];
        return `NOTE-${d+1}-${index+100}\t${status}\t${6+rnd(key,1)%90}\tShift review found a ${exceptions[rnd(key,2)%exceptions.length]}. The ${desks[rnd(key,3)%desks.length]} team recorded the condition at the staging area and kept the signed handoff receipt.`;
      });
      fixtures[name] = `ticket\taction\tunits\tnote\n${log.join('\n')}\n`;
      add('tool', `We received an actual shift report for ticket ${incident} at ${depots[d]}. Consult the local file ${name} to tell me the recorded action, unit count, and physical line number (header is line 1). Use tools only to read this named fixture; do not edit files or use the network. Return the ticket, action, units, and line number on one line.`,
        [incident,action,units,line]);
    } else {
      const a = rows[(i+1)%6][(i*13)%72], b = rows[(i+4)%6][(i*19)%72];
      const q = i % 3;
      const promptsByKind = [
        `For ${a.id} and ${b.id}, report each notification desk and deadline in minutes.`,
        `For ${a.id} and ${b.id}, which has the smaller batch limit? Give both limits and say if they tie.`,
        `During intake we are checking ${a.id} and ${b.id}. Give the exact exception named by each record.`
      ];
      const expected = [[a.desk,a.minutes,b.desk,b.minutes], [a.limit,b.limit], [a.issue,b.issue]][q];
      add('recall', `${promptsByKind[q]} Use only the reference packets already provided in chat. No tools for this question. Answer in at most two lines, with record IDs.`,
        [a.id,b.id,...expected]);
    }
  }
  return {seed,prompts,fixtures,checks};
}

function main() {
  const [output = 'dist/dsh-neon-ab', seed] = process.argv.slice(2);
  if (output === '--help') return console.log('node tools/make-dsh-ab.mjs [NEW_OUTPUT_DIR] [SEED]');
  if (process.argv.length > 4 || output.startsWith('--')) throw new Error('Invalid generator argument.');
  const run = suite(seed);
  const out = resolve(output);
  mkdirSync(out); // Require an unused destination; never overwrite a comparison run.
  for (const dir of ['prompts','workspace','workspace/fixtures']) mkdirSync(join(out,dir));
  for (const p of run.prompts) writeFileSync(join(out,p.file),p.text,{flag:'wx'});
  for (const [p,text] of Object.entries(run.fixtures)) writeFileSync(join(out,'workspace',p),text,{flag:'wx'});
  const manifest = { seed: run.seed, turns: run.prompts.length,
    prompts: run.prompts.map(({number,kind,file,text}) => ({number,kind,file,bytes:Buffer.byteLength(text),sha256:digest(text)})),
    fixtures: Object.entries(run.fixtures).map(([path,text]) => ({file:`workspace/${path}`,bytes:Buffer.byteLength(text),sha256:digest(text)})) };
  manifest.typedPromptBytes = manifest.prompts.reduce((sum,p) => sum+p.bytes,0);
  let prefix = 0, calls = 0, replay = 0;
  for (const p of manifest.prompts) {
    const steps = p.kind === 'tool' ? 2 : 1;
    prefix += p.bytes;
    replay += prefix * steps;
    calls += steps;
  }
  manifest.planningOnly = { assumedModelCalls: calls, promptReplayBytes: replay,
    roughPromptReplayTokensAtFourBytesPerToken: Math.round(replay/4) };
  writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  writeFileSync(join(out,'answer-key.json'),JSON.stringify(run.checks,null,2)+'\n',{flag:'wx'});
  writeFileSync(join(out,'READ-ME-FIRST.zh-CN.md'),readFileSync(new URL('../benchmarks/DSH-NEON-AB.zh-CN.md',import.meta.url)),{flag:'wx'});
  console.log(JSON.stringify({output:out,seed:run.seed,turns:manifest.turns,typedPromptBytes:manifest.typedPromptBytes,planningOnly:manifest.planningOnly},null,2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); }
  catch(e) { console.error(`make-dsh-ab: ${e.message}`); process.exitCode=1; }
}
