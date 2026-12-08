import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SCAN = 64 * 1024;
const REPLY = 3500;

export function evidenceTail(file, { match, lines = 8 } = {}) {
  if (!Number.isInteger(lines) || lines < 1 || lines > 20) throw new Error('Line limit must be in 1..20.');
  if (!file || /^[\\/]{2}/.test(file) || !statSync(file).isFile()) throw new Error('Expected an approved local text file.');
  const fd = openSync(file, 'r');
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error('Expected an approved local text file.');
    const start = Math.max(0, st.size - SCAN - 1);
    const data = Buffer.alloc(st.size - start);
    // The byte before the read window is used only to recognize a complete first line.
    let n = 0;
    while (n < data.length) {
      const got = readSync(fd, data, n, data.length - n, start + n);
      if (!got) break;
      n += got;
    }
    const tail = st.size > SCAN;
    const payload = data.subarray(tail ? 1 : 0, n);
    if (payload.includes(0)) throw new Error('Expected UTF-8 text, not a binary or UTF-16 file.');
    const skip = tail && data[0] !== 10;
    const firstEol = skip ? payload.indexOf(10) : -1;
    const bytes = skip ? payload.subarray(firstEol < 0 ? payload.length : firstEol + 1) : payload;
    const raw = bytes.toString('utf8').replace(/^\uFEFF/, '');
    const found = raw.split(/\r?\n/).filter(s => s && (match === undefined || s.includes(match)));
    const reply = { scannedBytes: payload.length, tailOnly: tail, skippedPartialFirstLine: skip,
      matchingLinesInWindow: found.length, omittedMatchingLines: found.length, lines: [] };
    for (const line of found.slice(-lines).reverse()) {
      const chars = Array.from(line);
      reply.lines.unshift(chars.length > 600 ? chars.slice(0, 599).join('') + '…' : line);
      reply.omittedMatchingLines--;
      if (Buffer.byteLength(JSON.stringify(reply)) > REPLY) { reply.lines.shift(); reply.omittedMatchingLines++; break; }
    }
    return reply;
  } finally { closeSync(fd); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file, ...args] = process.argv.slice(2);
    if (!file || file === '--help') console.log('node evidence-tail.mjs LOGFILE [--match LITERAL] [--lines 1..20]');
    else {
      const opt = {};
      for (let i = 0; i < args.length; i += 2) {
        if (args[i] === '--match' && typeof args[i + 1] === 'string' && args[i + 1].length) opt.match = args[i + 1];
        else if (args[i] === '--lines' && /^\d+$/.test(args[i + 1] ?? '')) opt.lines = Number(args[i + 1]);
        else throw new Error('Expected --match LITERAL or --lines 1..20.');
      }
      console.log(JSON.stringify(evidenceTail(file, opt)));
    }
  } catch (error) { console.error(`evidence-tail: ${error.code ?? error.message}`); process.exitCode = 1; }
}
