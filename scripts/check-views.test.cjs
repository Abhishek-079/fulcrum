// node --test scripts/check-views.test.cjs
const test = require('node:test'), assert = require('node:assert');
const { decide } = require('./check-views.cjs');
const C = globalThis.FulcrumCampaigns({}, {}, 'C');
const campaign = { created: 1_800_000_000, target: 1000 };
const code = C.code(3, 'GDZ4S2KVYDGQZANEDUPWKH3RQL46Q6V3NTXOBOCNQSYFV4XNHFWLNII6');
const video = (o = {}) => ({ status: { privacyStatus: o.privacy || 'public' }, snippet: { description: o.text ?? `My video\n${code}`, publishedAt: o.at || '2027-02-01T00:00:00Z' }, statistics: 'views' in o ? (o.views === null ? {} : { viewCount: o.views }) : { viewCount: '1000' } });

test('code names the campaign and the wallet', () => assert.equal(code, 'fulcrum-3-V4XNHFWLNII6'));
test('pays at the target', () => assert.equal(decide(video(), campaign, code).ok, true));
for (const [name, v, why] of [
  ['missing video', undefined, /private, deleted/], ['unlisted video', video({ privacy: 'unlisted' }), /not public/],
  ['no code', video({ text: 'hello' }), /description/], ['code for another campaign', video({ text: code.replace('-3-', '-4-') }), /description/],
  ['old video', video({ at: '2020-01-01T00:00:00Z' }), /older/], ['hidden count', video({ views: null }), /hidden/], ['one view short', video({ views: '999' }), /target/],
]) test(`refuses: ${name}`, () => { const d = decide(v, campaign, code); assert.equal(d.ok, false); assert.match(d.why, why); });

test('reads every usual YouTube link', () => {
  for (const t of ['dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3s', 'youtu.be/dQw4w9WgXcQ?si=x', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://youtube.com/live/dQw4w9WgXcQ?feature=share'])
    assert.equal(C.videoId(t), 'dQw4w9WgXcQ', t);
  for (const t of ['', 'hello', 'https://evil.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/@someone', 'https://notyoutube.com/shorts/dQw4w9WgXcQ']) assert.equal(C.videoId(t), null, t);
});
