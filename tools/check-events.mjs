import { readFileSync } from 'node:fs';
import { dshEvents } from './cache-audit.mjs';

const buf = readFileSync('C:/Users/10912/AppData/Roaming/dsh-desktop/harness/sessions/--c-Users-10912-Documents-ChatGPT-New~0020project-gemini-cache-kit-dist-dsh-neon-ab-northstar-v1-workspace--/session-73888737-0b92-434f-90e0-2eb8f2630a51/session.v4.jsonl.zstd');
for (const ev of dshEvents(buf)) {
  if (ev.type === 'assistant/message') {
    console.log('Sample assistant/message:', JSON.stringify(ev).slice(0, 300));
    break;
  }
}
