import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

// Command line arguments
const args = process.argv.slice(2);
let group = 'A'; // A or B
let cooldownSec = 18;
let maxPrompts = 26;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--group' && args[i + 1]) {
    group = args[++i].toUpperCase();
  } else if (args[i] === '--cooldown' && args[i + 1]) {
    cooldownSec = parseInt(args[++i], 10);
  } else if (args[i] === '--max' && args[i + 1]) {
    maxPrompts = parseInt(args[++i], 10);
  }
}

console.log(`[DSH-A/B-RUNNER] Starting Group ${group} execution (cooldown: ${cooldownSec}s, max prompts: ${maxPrompts})`);

function decodeBase64Url(value) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  return Buffer.from(value.replaceAll('-', '+').replaceAll('_', '/') + padding, 'base64');
}

function encodeBase64Url(value) {
  return Buffer.from(value).toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/u, '');
}

const rawSecret = "-BM59uVWwzxn1M6VnD1WHabbctaW_WtYQSXytuRmSn8";
const secretBuffer = decodeBase64Url(rawSecret);
const authority = "127.0.0.1:59218";
const cookiePrefix = "dsh-auth-";
const cookieName = cookiePrefix + encodeBase64Url(crypto.createHash("sha256").update(authority).digest());

const now = Date.now();
const payload = {
  version: 1,
  authority: authority,
  issuedAt: now - 1000,
  expiresAt: now + 86400000,
};

const body = encodeBase64Url(Buffer.from(JSON.stringify(payload), "utf8"));
const sig = encodeBase64Url(crypto.createHmac("sha256", secretBuffer).update(body).digest());
const cookieVal = `v1.${body}.${sig}`;

export async function callRpc(channel, endpoint, args) {
  const rpcId = crypto.randomUUID();
  const msg = {
    type: 'client-request',
    rpcId,
    method: endpoint,
    payload: { args }
  };
  const bodyData = JSON.stringify(msg);

  return new Promise((resolve, reject) => {
    const req = http.request(`http://${authority}${channel}/${endpoint}`, {
      method: "POST",
      headers: {
        "Host": authority,
        "Cookie": `${cookieName}=${cookieVal}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyData)
      }
    }, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, data: parsed });
        } catch (e) {
          resolve({ status: res.statusCode, raw: data });
        }
      });
    });
    req.on("error", reject);
    req.write(bodyData);
    req.end();
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getLocalIsoString() {
  const d = new Date();
  const tzOffset = -d.getTimezoneOffset();
  const diff = tzOffset >= 0 ? '+' : '-';
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return d.getFullYear() +
    '-' + pad(d.getMonth() + 1) +
    '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) +
    ':' + pad(d.getMinutes()) +
    ':' + pad(d.getSeconds()) +
    diff + pad(tzOffset / 60) + ':' + pad(tzOffset % 60);
}

async function run() {
  const kitRoot = 'c:/Users/10912/Documents/ChatGPT/New project/gemini-cache-kit';
  const workspacePath = path.join(kitRoot, 'dist/dsh-neon-ab-northstar-v1/workspace').replaceAll('\\', '/');
  const promptsDir = path.join(kitRoot, 'dist/dsh-neon-ab-northstar-v1/prompts');
  const outDir = path.join(kitRoot, 'dist/dsh-neon-ab-northstar-v1');

  const startTimeStr = getLocalIsoString();
  const startTime = Date.now();
  console.log(`[DSH-A/B-RUNNER] Group ${group} started at: ${startTimeStr}`);

  // 1. Create fresh session
  console.log(`[DSH-A/B-RUNNER] Creating fresh session in workspace: ${workspacePath}`);
  const createRes = await callRpc('/api', 'session/create', {
    request: {
      cwd: workspacePath
    }
  });

  if (!createRes.data?.result?.ok) {
    console.error('Failed to create session:', JSON.stringify(createRes));
    process.exit(1);
  }

  const sessionId = createRes.data.result.value.sessionId;
  console.log(`[DSH-A/B-RUNNER] Created Session ID: ${sessionId}`);

  // 2. Select model: ludies-api / gemini-4-hydrogen / high
  console.log(`[DSH-A/B-RUNNER] Selecting model: ludies-api / gemini-4-hydrogen (high reasoning)`);
  const modelRes = await callRpc('/api', 'session/selectModel', {
    request: {
      sessionId,
      provider: 'ludies-api',
      model: 'gemini-4-hydrogen',
      reasoningEffort: 'high'
    }
  });

  if (!modelRes.data?.result?.ok) {
    console.error('Failed to select model:', JSON.stringify(modelRes));
    process.exit(1);
  }

  // Read prompt files
  const promptFiles = fs.readdirSync(promptsDir)
    .filter(f => f.endsWith('.txt'))
    .sort()
    .slice(0, maxPrompts);

  console.log(`[DSH-A/B-RUNNER] Found ${promptFiles.length} prompt files to execute.`);

  const sessionResults = {
    group,
    sessionId,
    startTime: startTimeStr,
    turns: []
  };

  for (let idx = 0; idx < promptFiles.length; idx++) {
    const file = promptFiles[idx];
    const turnNum = idx + 1;
    const promptText = fs.readFileSync(path.join(promptsDir, file), 'utf8').trim();
    console.log(`\n========================================`);
    console.log(`[DSH-A/B-RUNNER] Turn ${turnNum}/${promptFiles.length}: ${file} (length: ${promptText.length} chars)`);
    console.log(`========================================`);

    const turnStartTime = Date.now();
    const promptRes = await callRpc('/api', 'session/prompt', {
      request: {
        requestId: crypto.randomUUID(),
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: promptText }]
      }
    });

    if (!promptRes.data?.result?.ok) {
      console.error(`[Turn ${turnNum}] Prompt call failed:`, JSON.stringify(promptRes));
    }

    // Poll wait until idle and not running
    let done = false;
    let recordsAccum = [];
    let waitCount = 0;

    while (!done) {
      waitCount++;
      const waitRes = await callRpc('/api', 'session/wait', {
        request: {
          sessionId,
          timeoutMs: 8000
        }
      });

      const resVal = waitRes.data?.result?.value;
      if (resVal) {
        const { reason, state, output } = resVal;
        if (output?.records?.length) {
          recordsAccum.push(...output.records);
        }
        if (reason === 'idle' && state?.running === false) {
          done = true;
          break;
        }
      } else {
        // Sleep a short moment if RPC returned empty or errored
        await sleep(1000);
      }
    }

    const turnDurationSec = ((Date.now() - turnStartTime) / 1000).toFixed(1);
    console.log(`[DSH-A/B-RUNNER] Turn ${turnNum} finished in ${turnDurationSec}s.`);

    // Extract assistant messages & usage from accumulated records
    let assistantTexts = [];
    let turnUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0 };

    for (const rec of recordsAccum) {
      if (rec.type === 'assistant/message') {
        if (rec.usage) {
          turnUsage.inputTokens += rec.usage.inputTokens || 0;
          turnUsage.outputTokens += rec.usage.outputTokens || 0;
          turnUsage.totalTokens += rec.usage.totalTokens || 0;
          turnUsage.cacheReadTokens += rec.usage.cacheReadTokens || 0;
        }
        if (rec.message?.content) {
          for (const c of rec.message.content) {
            if (c.type === 'text') assistantTexts.push(c.text);
          }
        }
      }
    }

    const answerSample = assistantTexts.join('\n').trim().slice(0, 150);
    console.log(`[Turn ${turnNum}] Usage: input=${turnUsage.inputTokens}, cacheRead=${turnUsage.cacheReadTokens}, out=${turnUsage.outputTokens}`);
    console.log(`[Turn ${turnNum}] Answer: ${answerSample.replace(/\n/g, ' ')}...`);

    sessionResults.turns.push({
      turn: turnNum,
      file,
      durationSec: turnDurationSec,
      usage: turnUsage,
      answer: assistantTexts.join('\n').trim()
    });

    if (idx < promptFiles.length - 1 && cooldownSec > 0) {
      console.log(`[DSH-A/B-RUNNER] Cooling down for ${cooldownSec}s...`);
      await sleep(cooldownSec * 1000);
    }
  }

  const endTimeStr = getLocalIsoString();
  const totalElapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
  sessionResults.endTime = endTimeStr;
  sessionResults.totalElapsedSec = totalElapsedSec;

  const outFilePath = path.join(outDir, `dsh-ab-run-group-${group}.json`);
  fs.writeFileSync(outFilePath, JSON.stringify(sessionResults, null, 2), 'utf8');
  console.log(`\n========================================`);
  console.log(`[DSH-A/B-RUNNER] Group ${group} complete!`);
  console.log(`[DSH-A/B-RUNNER] Start Time: ${startTimeStr}`);
  console.log(`[DSH-A/B-RUNNER] End Time:   ${endTimeStr}`);
  console.log(`[DSH-A/B-RUNNER] Session ID: ${sessionId}`);
  console.log(`[DSH-A/B-RUNNER] Results saved to: ${outFilePath}`);
  console.log(`========================================\n`);
}

run().catch(err => {
  console.error('[DSH-A/B-RUNNER] Fatal error:', err);
  process.exit(1);
});
