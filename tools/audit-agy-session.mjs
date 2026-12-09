import fs from 'node:fs';
import path from 'node:path';

const sessionArg = process.argv[2];
if (!sessionArg) {
  console.log('Usage: node audit-agy-session.mjs <conversation-id or path/to/transcript.jsonl>');
  process.exit(1);
}

let transcriptPath = sessionArg;
if (!fs.existsSync(transcriptPath)) {
  const candidate = `C:/Users/10912/.gemini/antigravity/brain/${sessionArg}/.system_generated/logs/transcript.jsonl`;
  if (fs.existsSync(candidate)) {
    transcriptPath = candidate;
  } else {
    console.error(`File not found: ${sessionArg} nor ${candidate}`);
    process.exit(1);
  }
}

const answerKeyPath = 'C:/Users/10912/Documents/ChatGPT/New project/gemini-cache-kit/dist/dsh-neon-ab-northstar-v1/answer-key.json';
let answerKey = {};
if (fs.existsSync(answerKeyPath)) {
  answerKey = JSON.parse(fs.readFileSync(answerKeyPath, 'utf8'));
}

const lines = fs.readFileSync(transcriptPath, 'utf8').split(/\r?\n/).filter(Boolean);
const turns = [];
let totalInput = 0;
let totalCacheRead = 0;
let totalOutput = 0;
let totalCalls = 0;
let cacheHitCalls = 0;

for (let i = 0; i < lines.length; i++) {
  try {
    const ev = JSON.parse(lines[i]);
    if (ev.source === 'MODEL' && (ev.type === 'PLANNER_RESPONSE' || ev.type === 'MODEL_OUTPUT' || ev.input_tokens !== undefined)) {
      const inTok = ev.input_tokens || 0;
      const cacheTok = ev.cache_read_tokens || 0;
      const outTok = ev.output_tokens || 0;
      totalInput += inTok;
      totalCacheRead += cacheTok;
      totalOutput += outTok;
      totalCalls++;
      if (cacheTok > 0) cacheHitCalls++;

      turns.push({
        stepIndex: ev.step_index,
        time: ev.created_at,
        inputTokens: inTok,
        cacheReadTokens: cacheTok,
        outputTokens: outTok,
        content: (ev.content || '').trim().replace(/\r?\n/g, ' ')
      });
    }
  } catch (e) {
    // skip malformed lines
  }
}

console.log('========================================================');
console.log(`Audited Transcript: ${transcriptPath}`);
console.log(`Total Model Turns:  ${totalCalls}`);
console.log(`Total Input Tokens: ${totalInput.toLocaleString()}`);
console.log(`Total Cache Read:   ${totalCacheRead.toLocaleString()}`);
console.log(`Total Output:       ${totalOutput.toLocaleString()}`);
const cachedInputPct = totalInput > 0 ? (totalCacheRead / totalInput * 100).toFixed(2) : '0.00';
const requestHitPct = totalCalls > 0 ? (cacheHitCalls / totalCalls * 100).toFixed(2) : '0.00';
console.log(`Cached Input Token Ratio (ΣCacheRead / ΣInput): ${cachedInputPct}%`);
console.log(`Request Hit Rate (${cacheHitCalls}/${totalCalls}): ${requestHitPct}%`);
console.log('--------------------------------------------------------');
console.log('Turn Breakdown:');
turns.forEach((t, idx) => {
  const pct = t.inputTokens > 0 ? (t.cacheReadTokens / t.inputTokens * 100).toFixed(1) : '0.0';
  const preview = t.content.length > 70 ? t.content.slice(0, 70) + '...' : t.content;
  console.log(`[Turn ${idx + 1}] Input: ${t.inputTokens} | CacheRead: ${t.cacheReadTokens} (${pct}%) | Out: ${t.outputTokens} | Ans: ${preview}`);
});
console.log('========================================================');
