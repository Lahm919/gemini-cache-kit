import { readFileSync } from 'node:fs';
import { dshEvents } from './cache-audit.mjs';

const key = JSON.parse(readFileSync('c:/Users/10912/Documents/ChatGPT/New project/gemini-cache-kit/dist/dsh-neon-ab-northstar-v1/answer-key.json', 'utf8'));

const files = {
  A: 'C:/Users/10912/AppData/Roaming/dsh-desktop/harness/sessions/--c-Users-10912-Documents-ChatGPT-New~0020project-gemini-cache-kit-dist-dsh-neon-ab-northstar-v1-workspace--/session-ad9d42e9-d9be-4e1e-bd50-b9a2968897e1/session.v4.jsonl.zstd',
  B: 'C:/Users/10912/AppData/Roaming/dsh-desktop/harness/sessions/--c-Users-10912-Documents-ChatGPT-New~0020project-gemini-cache-kit-dist-dsh-neon-ab-northstar-v1-workspace--/session-73888737-0b92-434f-90e0-2eb8f2630a51/session.v4.jsonl.zstd'
};

for (const [grp, filePath] of Object.entries(files)) {
  const buf = readFileSync(filePath);
  const events = Array.from(dshEvents(buf));
  const assistantMsgs = events.filter(e => e.type === 'assistant/message');
  console.log(`\n================ Group ${grp} ================`);
  console.log(`Total events: ${events.length}, Assistant messages: ${assistantMsgs.length}`);

  let matchCount = 0;
  const promptKeys = Object.keys(key).sort();
  for (const fn of promptKeys) {
    const target = key[fn];
    let matched = false;
    for (const msg of assistantMsgs) {
      const contentParts = msg.data?.message?.content || [];
      const textParts = contentParts.map(p => p.text || (typeof p === 'string' ? p : '')).join(' ');
      if (Array.isArray(target)) {
        const all = target.every(item => textParts.toLowerCase().includes(String(item).toLowerCase()));
        if (all) {
          matched = true;
          break;
        }
      } else if (typeof target === 'string') {
        if (textParts.toLowerCase().includes(target.toLowerCase())) {
          matched = true;
          break;
        }
      }
    }
    if (matched) matchCount++;
    console.log(`[${fn}] target: ${JSON.stringify(target)} -> ${matched ? 'MATCH (100% CORRECT)' : 'MISMATCH'}`);
  }
  console.log(`Group ${grp} Accuracy: ${matchCount}/${promptKeys.length} (${(matchCount/promptKeys.length*100).toFixed(1)}%)`);
}
