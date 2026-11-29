/* node gdrive-sync/test/sync-guard.test.js */
'use strict';
const assert = require('assert');
const zlib = require('zlib');
const g = require('../printcad-sync-guard.js');

function eq(actual, expected, msg) {
  assert.strictEqual(actual, expected, (msg || '') + ' expected ' + expected + ' got ' + actual);
}

eq(g.classify({ updatedAt: 1000 }, { lastModified: 1000 }, null), 'same', 'equal times');
eq(g.classify({ updatedAt: 1000 }, { lastModified: 5000 }, null), 'stale', 'remote newer, no ledger');
eq(g.classify({ updatedAt: 5000 }, { lastModified: 1000 }, null), 'local-newer', 'local newer, no ledger');
eq(g.classify({ updatedAt: 1000 }, null, null), 'same', 'no cloud copy');
eq(g.classify({ updatedAt: 3000 }, { lastModified: 4000 }, { local: 2000, remote: 2000 }), 'conflict', 'both newer than last sync');
eq(g.classify({ updatedAt: 2000 }, { lastModified: 4000 }, { local: 2000, remote: 2000 }), 'stale', 'only cloud moved');
eq(g.classify({ updatedAt: 4000 }, { lastModified: 2000 }, { local: 2000, remote: 2000 }), 'local-newer', 'only this device moved');
eq(g.classify({ updatedAt: 2000 }, { lastModified: 2000 }, { local: 1000, remote: 1000, diverged: true }), 'conflict', 'explicit diverge');

eq(g.decideUpload(null, { remoteTime: 9, hash: 'a' }), 'allow', 'no ledger');
eq(g.decideUpload({ diverged: true, hash: 'a', remote: 50 }, { hash: 'a', remoteTime: 50 }), 'refuse-silent', 'same bytes while diverged');
eq(g.decideUpload({ diverged: true, hash: 'a', remote: 50 }, { hash: 'b', remoteTime: 50 }), 'refuse-conflict', 'edited while diverged');
eq(g.decideUpload({ remote: 100, hash: 'a' }, { remoteTime: 200, hash: 'b' }), 'refuse-conflict', 'cloud moved and local bytes differ');
eq(g.decideUpload({ remote: 100, hash: 'a' }, { remoteTime: 200, hash: 'a' }), 'refuse-silent', 'cloud moved, local bytes unchanged');
eq(g.decideUpload({ remote: 100, hash: 'old', allowUpload: true }, { remoteTime: 200, hash: 'new' }), 'allow', 'explicit keep-local');
eq(g.decideUpload({ remote: 100, hash: 'a' }, { remoteTime: 100, hash: 'changed' }), 'allow', 'cloud unchanged');

const h1 = g.hashBytes(Uint8Array.from([1, 2, 3, 4]));
const h2 = g.hashBytes(Uint8Array.from([1, 2, 3, 4]));
const h3 = g.hashBytes(Uint8Array.from([1, 2, 3, 5]));
eq(h1, h2, 'hash stable');
assert.notStrictEqual(h1, h3, 'hash changes with bytes');

eq(g.countObjects({ shapes: [{}, {}, {}] }), 3, 'shape list');
eq(g.countObjects({ features: [{ kind: 'box' }, { kind: 'group' }, { kind: 'cylinder' }] }), 2, 'features skip groups');
const drawn = g.collectDrawShapes({
  features: [{ kind: 'box', x: 10, z: 4, width: 20, depth: 8, height: 6, color: '#c45c26' }]
});
eq(drawn.length, 1, 'drawable shape');

function zipStored(name, text) {
  const data = Buffer.from(text);
  const nameB = Buffer.from(name);
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4);
  lh.writeUInt16LE(0, 8);
  lh.writeUInt32LE(data.length, 18);
  lh.writeUInt32LE(data.length, 22);
  lh.writeUInt16LE(nameB.length, 26);
  return Buffer.concat([lh, nameB, data]);
}
function zipDeflated(name, text) {
  const raw = Buffer.from(text);
  const data = zlib.deflateRawSync(raw);
  const nameB = Buffer.from(name);
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4);
  lh.writeUInt16LE(8, 8);
  lh.writeUInt32LE(data.length, 18);
  lh.writeUInt32LE(raw.length, 22);
  lh.writeUInt16LE(nameB.length, 26);
  return Buffer.concat([lh, nameB, data]);
}

const project = JSON.stringify({
  projectName: 'Bracket',
  shapes: [
    { kind: 'box', x: 0, z: 0, width: 30, depth: 20, height: 10, color: '#336699' },
    { kind: 'cylinder', x: 40, z: 10, size: 8, height: 12, color: '#aa5522' }
  ]
});

(async function () {
  const stored = await g.projectJsonFromBytes(zipStored('project.json', project));
  eq(stored.projectName, 'Bracket', 'stored zip json');
  eq(g.countObjects(stored), 2, 'count from stored zip');
  const packed = await g.projectJsonFromBytes(zipDeflated('project.json', project));
  eq(packed.shapes.length, 2, 'deflated zip json');
  const legacy = await g.projectJsonFromBytes(Buffer.from(project));
  eq(legacy.projectName, 'Bracket', 'legacy json');
  const when = g.formatWhen(Date.UTC(2026, 10, 29, 15, 4, 0));
  assert.ok(/2026/.test(when), 'date contains year: ' + when);
  assert.ok(when.length > 8, 'date is readable: ' + when);
  console.log('sync-guard tests passed');
  console.log('sample time:', when);
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
