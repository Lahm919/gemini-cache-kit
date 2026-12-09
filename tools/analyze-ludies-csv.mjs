import fs from 'fs';

const csvPath = 'C:/Users/10912/.gemini/antigravity/brain/6d7a6c7e-49e0-423b-b1b2-a928f8edb995/.user_uploaded/media_1796831997372_0a75d765.csv';
const lines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/).slice(1);

const records = lines.map(line => {
  const parts = line.split(',').map(s => s.replace(/^"|"$/g, ''));
  const [time, token, type, resp, duration, latency, model, input, cacheRead, cacheWrite, output, cost, ip, reqId] = parts;
  const inTok = parseInt(input, 10);
  const crTok = parseInt(cacheRead, 10);
  const outTok = parseInt(output, 10);
  const costNum = parseFloat(cost.replace('$', ''));
  const hitRate = (crTok / inTok) * 100;
  return { time, duration: parseInt(duration, 10), latency: parseInt(latency, 10), model, inTok, crTok, outTok, costNum, hitRate, reqId };
});

const highHit = records.filter(r => r.hitRate >= 80);
const lowHit = records.filter(r => r.hitRate < 80);

const sum = arr => arr.reduce((acc, r) => acc + r.costNum, 0);
const avg = (arr, key) => arr.reduce((acc, r) => acc + r[key], 0) / arr.length;

console.log(JSON.stringify({
  totalRecords: records.length,
  highHitCount: highHit.length,
  lowHitCount: lowHit.length,
  highHitAvgRate: avg(highHit, 'hitRate').toFixed(2) + '%',
  highHitAvgCost: '$' + avg(highHit, 'costNum').toFixed(4),
  highHitAvgInTok: Math.round(avg(highHit, 'inTok')),
  highHitAvgCrTok: Math.round(avg(highHit, 'crTok')),
  lowHitAvgRate: avg(lowHit, 'hitRate').toFixed(2) + '%',
  lowHitAvgCost: '$' + avg(lowHit, 'costNum').toFixed(4),
  lowHitAvgInTok: Math.round(avg(lowHit, 'inTok')),
  lowHitAvgCrTok: Math.round(avg(lowHit, 'crTok')),
  lowHitRecords: lowHit,
  costSavingsRatio: ((1 - (avg(highHit, 'costNum') / avg(lowHit, 'costNum'))) * 100).toFixed(2) + '%'
}, null, 2));
