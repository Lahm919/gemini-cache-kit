import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = path => {
  try { return { state: 'read', value: JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) }; }
  catch (e) { return { state: e.code === 'ENOENT' ? 'missing' : 'unreadable' }; }
};
export function check(gatewayDoc, switchDoc) {
  const gw = gatewayDoc.value?.gateway;
  let endpoint = 'unknown';
  try {
    const u = new URL(gw?.url);
    if (/^(?:localhost|127\.[\d.]+|\[::1\])$/i.test(u.hostname)) endpoint = 'local';
    else if (u.protocol === 'https:' && u.hostname === 'api.ludies.best' && !u.port && !u.username && !u.password && !u.search && !u.hash) endpoint = 'ludies-https';
    else if (u.protocol === 'http:' || u.protocol === 'https:') endpoint = 'other';
  } catch {}
  const proto = typeof gw?.wireProtocol === 'string' ? gw.wireProtocol.toLowerCase() : '';
  const mode = switchDoc.value?.apps?.agy?.mode;
  const expected = endpoint === 'ludies-https' && proto === 'openai' && mode === 'direct';
  return { antigravityConfig: gatewayDoc.state, ccSwitchState: switchDoc.state, endpoint,
    wireProtocol: ['openai','genai','anthropic'].includes(proto) ? proto : 'unknown',
    ccSwitchMode: ['direct','proxy'].includes(mode) ? mode : 'unknown',
    pluginRegisteredAndEnabled: gatewayDoc.value?.plugins?.['stable-prompt-prefix']?.enabled === true,
    localConfigMatchesLudiesOpenAIDirect: expected,
    actualRequestVerified: false,
    next: expected ? 'Check a real Ludies request on this device for /v1/chat/completions; local settings alone do not prove the route.' :
      'Review the Antigravity provider and direct-mode protocol in CC Switch on this device. No changes made.' };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argv = process.argv.slice(2), args = {};
  if (argv.includes('--help')) console.log('node tools/check-direct.mjs [--agy-config FILE] [--cc-state FILE]');
  else {
    for (let i = 0; i < argv.length; i += 2) {
      if (!['--agy-config','--cc-state'].includes(argv[i]) || !argv[i+1] || argv[i+1].startsWith('--')) {
        console.error('Expected --agy-config FILE or --cc-state FILE.'); process.exit(1);
      }
      args[argv[i]] = argv[i+1];
    }
    console.log(JSON.stringify(check(load(args['--agy-config'] ?? join(homedir(),'.gemini','config','config.json')),
      load(args['--cc-state'] ?? join(homedir(),'.cc-switch','live-state.json'))),null,2));
  }
}
