'use strict';
// Run:  node dev/test-backend.js
const assert = require('assert');
const { createBackend } = require('./gas-mock');

const PW = 'test-pass';
const fakeGifts = (tag) => [1, 2, 3, 4, 5].map((i) => ({ name: `${tag} gift ${i}` }));

function setup(n) {
  const b = createBackend({ adminPassword: PW });
  const names = Array.from({ length: n }, (_, i) => `Member ${String(i + 1).padStart(2, '0')}`);
  const r = b.call('adminAdd', { password: PW, text: names.join('\n') });
  assert(r.ok, r.error);
  const cfg = b.call('config');
  assert.strictEqual(cfg.participants.length, n);
  return { b, people: cfg.participants.map((p, i) => ({ ...p, email: `m${i}@test.lk` })) };
}

function login(b, p) {
  const r = b.call('login', { participantId: p.id, email: p.email, phone: '0771234567' });
  assert(r.ok, r.error);
  return r;
}
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---- 1. 35 people, random order, wish lists submitted gradually ----
function fullRun(n, trial) {
  const { b, people } = setup(n);
  const order = shuffle(people.slice());
  const submitted = new Set();
  const result = {};
  for (const p of order) {
    login(b, p);
    const s = b.call('saveGifts', { participantId: p.id, email: p.email, gifts: fakeGifts(p.name) });
    assert(s.ok, s.error);
    submitted.add(p.id);
    const d = b.call('draw', { participantId: p.id, email: p.email });
    assert(d.ok, `trial ${trial}: ${d.error}`);
    assert.notStrictEqual(d.drawn.name, p.name, 'drew themselves!');
    result[p.name] = d.drawn.name;
  }
  const targets = Object.values(result);
  assert.strictEqual(new Set(targets).size, n, 'duplicate targets');
  assert.strictEqual(targets.length, n);
  // every email sent once at draw time + one follow-up per person drawn before they submitted
  const admin = b.call('adminState', { password: PW }).state;
  admin.participants.forEach((p) => {
    assert.strictEqual(p.givesTo, result[p.name]);
    assert(p.receivesFrom, 'nobody drew ' + p.name);
    assert.strictEqual(p.emailStatus, 'sent', `${p.name} email status ${p.emailStatus}`);
  });
  return b;
}
for (let t = 0; t < 300; t++) fullRun(t % 7 === 0 ? 2 + (t % 5) : 35, t);
console.log('OK  300 random full draws are valid permutations (no self, no duplicates, no dead-ends)');

// ---- 2. Follow-up email when drawn person had no wish list yet ----
{
  const { b, people } = setup(3);
  const [a, c, d] = people;
  [a, c, d].forEach((p) => login(b, p));
  b.call('saveGifts', { participantId: a.id, email: a.email, gifts: fakeGifts('A') });
  b.call('saveGifts', { participantId: c.id, email: c.email, gifts: fakeGifts('C') });
  const r = b.call('draw', { participantId: a.id, email: a.email });
  assert(r.ok);
  const first = b.mails.length;
  if (r.drawn.listStatus === 'list') {
    // drew C (already has a list): normal email
    assert.strictEqual(r.drawn.emailStatus, 'sent');
  } else {
    assert.strictEqual(r.drawn.emailStatus, 'awaiting-wishlist');
  }
  // D submits late -> if A drew D, A gets a follow-up
  b.call('saveGifts', { participantId: d.id, email: d.email, gifts: fakeGifts('D') });
  if (r.drawn.listStatus !== 'list') {
    assert.strictEqual(b.mails.length, first + 1);
    assert(/wish list is ready/.test(b.mails[b.mails.length - 1].subject));
  }
  console.log('OK  follow-up email logic');
}

// ---- 3. Validation + security ----
{
  const { b, people } = setup(4);
  const [a, c] = people;
  assert(!b.call('login', { participantId: a.id, email: 'nope' }).ok, 'invalid email accepted');
  assert(b.call('login', { participantId: a.id, email: a.email }).ok);
  assert(!b.call('login', { participantId: a.id, email: 'other@test.lk' }).ok, 'someone else logged in as A');
  assert(!b.call('login', { participantId: c.id, email: a.email }).ok, 'same email reused for another name');
  assert(!b.call('login', { participantId: c.id, email: c.email, phone: 'abc' }).ok, 'bad phone accepted');
  const bad = (gifts, why) => assert(!b.call('saveGifts', { participantId: a.id, email: a.email, gifts }).ok, why);
  bad(fakeGifts('x').concat([{ name: 'sixth', price: 5 }]), 'accepted 6 gifts');
  bad(fakeGifts('x').map((g, i) => (i === 1 ? { ...g, name: 'gift  X 1' } : g)).map((g, i) => (i === 0 ? { ...g, name: 'Gift X 1' } : g)), 'accepted duplicate gifts');
  // optional: 4 gifts, missing prices, and an empty list are all fine
  assert(b.call('saveGifts', { participantId: a.id, email: a.email, gifts: fakeGifts('x').slice(0, 4) }).ok, '4 gifts rejected');
  assert(b.call('saveGifts', { participantId: a.id, email: a.email, gifts: [{ name: 'Book' }, { name: 'Pen' }, { name: '' }, { name: ' ' }, { name: '' }] }).ok, 'partial list rejected');
  const st2 = b.call('login', { participantId: a.id, email: a.email });
  assert.deepStrictEqual(st2.me.gifts, [{ name: 'Book' }, { name: 'Pen' }], 'blank rows not ignored or price stored');
  assert(b.call('saveGifts', { participantId: a.id, email: a.email, gifts: [{ name: 'Mug', price: 99999 }] }).ok, 'old-style price field should simply be ignored');
  assert.deepStrictEqual(b.call('login', { participantId: a.id, email: a.email }).me.gifts, [{ name: 'Mug' }], 'price was stored');
  assert(b.call('saveGifts', { participantId: a.id, email: a.email, gifts: fakeGifts('x') }).ok);
  // admin changes max; closing the draw blocks drawing
  assert(!b.call('adminState', { password: 'wrong' }).ok, 'wrong admin password accepted');
  assert(b.call('adminSettings', { password: PW, eventTitle: 'T', maxAmount: 500, drawOpen: false, popupTitle: 'Hi', popupMessage: 'Msg' }).ok);
  assert(!b.call('draw', { participantId: a.id, email: a.email }).ok, 'drew while closed');
  assert(b.call('config').settings.maxAmount === 500);
  assert(b.call('adminSettings', { password: PW, eventTitle: 'T', maxAmount: 500, drawOpen: true, popupTitle: 'Hi', popupMessage: 'Msg' }).ok);
  const d = b.call('draw', { participantId: a.id, email: a.email });
  assert(d.ok && d.popup.message === 'Msg', 'popup message not returned');
  // wish list locked after drawing
  assert(!b.call('saveGifts', { participantId: a.id, email: a.email, gifts: fakeGifts('x') }).ok, 'wish list not locked after draw');
  // removal blocked mid-draw; allowed after reset
  assert(!b.call('adminRemove', { password: PW, id: c.id }).ok);
  assert(b.call('adminResetAll', { password: PW }).ok);
  assert(b.call('adminRemove', { password: PW, id: c.id }).ok);
  // public config never leaks emails or draws
  const cfg = JSON.stringify(b.call('config'));
  assert(!/@test\.lk/.test(cfg) && !/givesTo|drawn/.test(cfg), 'config leaks private data');
  // a participant's own response never leaks the draw of others
  console.log('OK  validation, auth, settings, locks');
}

// ---- 3b. Wish list and price are optional ----
{
  const { b, people } = setup(3);
  const [a, c, d] = people;
  [a, c, d].forEach((p) => login(b, p));
  // A never touches the wish step and draws straight away
  let r = b.call('draw', { participantId: a.id, email: a.email });
  assert(r.ok, r.error);
  assert.strictEqual(r.drawn.emailStatus, 'awaiting-wishlist');
  const target = [c, d].find((x) => x.name === r.drawn.name);
  assert.strictEqual(r.drawn.listStatus, 'pending');
  const before = b.mails.length;
  // target skips the wish list -> A gets an "update" email saying the gift is their choice
  const sk = b.call('saveGifts', { participantId: target.id, email: target.email, gifts: [] });
  assert(sk.ok && sk.me.submitted && sk.me.gifts.length === 0);
  assert.strictEqual(b.mails.length, before + 1);
  assert(/Update about/.test(b.mails[b.mails.length - 1].subject));
  assert(/did not add a wish list/.test(b.mails[b.mails.length - 1].body));
  let st = b.call('adminState', { password: PW }).state.participants;
  assert(st.find((x) => x.name === target.name).skipped === true);
  assert(st.find((x) => x.name === a.name).emailStatus === 'sent');
  // prices optional in the stored list + email
  const other = [c, d].find((x) => x !== target);
  assert(b.call('saveGifts', { participantId: other.id, email: other.email, gifts: [{ name: 'Tea' }, { name: 'Socks' }] }).ok);
  const dd = b.call('draw', { participantId: other.id, email: other.email });
  assert(dd.ok, dd.error);
  console.log('OK  wish list optional, names only (skip, partial, follow-up email)');
}

// ---- 4. Email failure is reported, not fatal ----
{
  const b = createBackend({ adminPassword: PW, failMail: () => true });
  b.call('adminAdd', { password: PW, text: 'Ann\nBob' });
  const [a] = b.call('config').participants;
  b.call('login', { participantId: a.id, email: 'ann@test.lk' });
  b.call('saveGifts', { participantId: a.id, email: 'ann@test.lk', gifts: fakeGifts('A') });
  const d = b.call('draw', { participantId: a.id, email: 'ann@test.lk' });
  assert(d.ok && d.drawn.emailStatus === 'failed');
  console.log('OK  mail failure handled');
}

// ---- 5. Pre-registered emails (admin pastes "Name, email, phone") ----
{
  const b = createBackend({ adminPassword: PW });
  const r = b.call('adminAdd', { password: 'x', text: 'A' });
  assert(!r.ok);
  const b2 = createBackend({ adminPassword: PW });
  const add = b2.call('adminAdd', { password: PW, text: 'Ann, ann@test.lk, 0771112233\nBob, bad-email\nAnn' });
  assert(add.ok && add.state.participants.length === 1 && /Skipped/.test(add.message), add.message);
  const ann = b2.call('config').participants[0];
  assert(!b2.call('login', { participantId: ann.id, email: 'imposter@test.lk' }).ok);
  assert(b2.call('login', { participantId: ann.id, email: 'ANN@test.lk' }).ok);
  console.log('OK  pre-registered emails enforced');
}
console.log('\nAll backend tests passed.');
