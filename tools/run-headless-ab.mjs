import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const LS_ADDRESS = process.env.ANTIGRAVITY_LS_ADDRESS;
const CSRF_TOKEN = process.env.ANTIGRAVITY_CSRF_TOKEN;
const PROJECT_ID = process.env.ANTIGRAVITY_PROJECT_ID;

if (!LS_ADDRESS || !CSRF_TOKEN) {
  console.error('Missing ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN in environment');
  process.exit(1);
}

const [host, portStr] = LS_ADDRESS.split(':');
const port = parseInt(portStr, 10);

const KIT_ROOT = 'c:/Users/10912/Documents/ChatGPT/New project/gemini-cache-kit';
const PROMPT_DIR = path.join(KIT_ROOT, 'dist/dsh-neon-ab-northstar-v1/prompts');
const ANSWER_KEY_PATH = path.join(KIT_ROOT, 'dist/dsh-neon-ab-northstar-v1/answer-key.json');

const answerKey = fs.existsSync(ANSWER_KEY_PATH)
  ? JSON.parse(fs.readFileSync(ANSWER_KEY_PATH, 'utf8'))
  : {};

function requestJson(pathUrl, bodyObj) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(bodyObj);
    const req = http.request(
      {
        host,
        port,
        path: pathUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': CSRF_TOKEN,
          'Content-Length': Buffer.byteLength(postData)
        }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(data));
            } catch (err) {
              resolve(data);
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${data}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

function getTranscriptPath(convId) {
  return `C:/Users/10912/.gemini/antigravity/brain/${convId}/.system_generated/logs/transcript.jsonl`;
}

function countCompletedTurns(convId) {
  const file = getTranscriptPath(convId);
  if (!fs.existsSync(file)) return { turns: 0, done: false, lastStatus: '' };
  try {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
    let turns = 0;
    let done = false;
    let lastStatus = '';
    for (const l of lines) {
      try {
        const ev = JSON.parse(l);
        if (ev.source === 'MODEL' && (ev.type === 'PLANNER_RESPONSE' || ev.input_tokens !== undefined)) {
          turns++;
          lastStatus = ev.status || '';
          done = ev.status === 'DONE';
        }
      } catch (e) {}
    }
    return { turns, done, lastStatus };
  } catch (err) {
    return { turns: 0, done: false, lastStatus: '' };
  }
}

async function waitForTurnDone(convId, expectedTurnCount, timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const st = countCompletedTurns(convId);
    if (st.turns >= expectedTurnCount && st.done) {
      return st;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timeout waiting for turn ${expectedTurnCount} to reach DONE`);
}

async function run() {
  console.log('========================================================');
  console.log(' Antigravity Headless Benchmark Runner (Northstar v1)');
  console.log(` Target Server: http://${LS_ADDRESS}`);
  console.log('========================================================');

  let convId = process.argv[2];
  let startTurn = 1;

  if (!convId) {
    console.log('[Turn 1/26] Creating new benchmark conversation...');
    const p1 = fs.readFileSync(path.join(PROMPT_DIR, '01.txt'), 'utf8');
    const resp = await requestJson('/product.v1.ConversationService/CreateConversation', {
      projectId: PROJECT_ID || 'c:/Users/10912/Documents/ChatGPT/New project/gemini-cache-kit/dist/dsh-neon-ab-northstar-v1/workspace',
      title: 'Northstar v1 Optimized ON Headless A/B',
      model: 'gemini-4-hydrogen-high',
      prompt: [{ text: p1 }]
    });

    convId = resp.conversationId || resp.cascadeId || resp.conversation?.id || resp.cascade?.id;
    if (!convId) {
      console.error('Failed to parse conversation ID from response:', resp);
      process.exit(1);
    }
    console.log(`Created conversation: ${convId}`);
    console.log('Waiting for Turn 1 to complete...');
    await waitForTurnDone(convId, 1);
    console.log('Turn 1 completed! Cooling down 18s...');
    await new Promise((r) => setTimeout(r, 18000));
    startTurn = 2;
  } else {
    console.log(`Resuming conversation: ${convId}`);
    const st = countCompletedTurns(convId);
    console.log(`Current state: ${st.turns} completed turns.`);
    startTurn = st.turns + 1;
  }

  for (let t = startTurn; t <= 26; t++) {
    const filename = String(t).padStart(2, '0') + '.txt';
    const filePath = path.join(PROMPT_DIR, filename);
    if (!fs.existsSync(filePath)) {
      console.error(`Prompt file not found: ${filePath}`);
      break;
    }
    const text = fs.readFileSync(filePath, 'utf8');
    console.log(`\n[${new Date().toLocaleTimeString()}] Sending Turn ${t} / 26 (${filename}, ${text.length} chars)...`);

    await requestJson('/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage', {
      cascade_id: convId,
      message_text: text
    });

    console.log(`Turn ${t} dispatched. Waiting for model response...`);
    const res = await waitForTurnDone(convId, t);
    console.log(`Turn ${t} DONE (total recorded turns: ${res.turns})`);

    if (t < 26) {
      console.log('Cooling down 18s to protect rate limits and stabilize cache...');
      await new Promise((r) => setTimeout(r, 18000));
    }
  }

  console.log('\n========================================================');
  console.log(`All 26 turns finished for conversation: ${convId}`);
  console.log('Running audit...');
  console.log('========================================================\n');
}

run().catch((err) => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
