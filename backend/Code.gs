/**
 * Rotaract Secret Santa — backend
 * Google Apps Script web app, bound to a Google Sheet (the Sheet is the database).
 * Setup steps are in README.md.
 *
 * Why a backend at all? So that nobody can peek at who drew whom: the draw runs
 * here, on the server. Participants only ever receive their OWN draw result.
 */

// ===================== CHANGE THIS BEFORE DEPLOYING =====================
const ADMIN_PASSWORD = 'CHANGE-ME-BEFORE-DEPLOYING';
// ========================================================================

const GIFT_COUNT = 5;
const CURRENCY = 'Rs.';
const SHEET_P = 'Participants';
const SHEET_S = 'Settings';
const P_HEADERS = [
  'ID', 'Name', 'Email', 'Phone', 'Wish List (JSON)', 'Wish List Saved At',
  'Drew (Participant ID)', 'Drawn At', 'Email Status'
];
const DEFAULTS = {
  eventTitle: 'Rotaract Secret Santa 2026',
  maxAmount: '1000',
  drawOpen: 'true',
  popupTitle: 'Your draw is done! 🎄',
  popupMessage:
    'Keep your Secret Santa a secret until the reveal party!\n\n' +
    'Please keep your gift within the budget and have it ready by the gift-exchange day. ' +
    'Happy holidays from the Rotaract family!'
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ROUTES = {
  // participants
  config: routeConfig_,
  login: routeLogin_,
  saveGifts: routeSaveGifts_,
  draw: routeDraw_,
  // admin
  adminState: routeAdminState_,
  adminAdd: routeAdminAdd_,
  adminSettings: routeAdminSettings_,
  adminEdit: routeAdminEdit_,
  adminResetDraw: routeAdminResetDraw_,
  adminResetAll: routeAdminResetAll_,
  adminRemove: routeAdminRemove_,
  adminResend: routeAdminResend_
};

/* ------------------------------------------------------------------ */
/* Entry points                                                       */
/* ------------------------------------------------------------------ */

function doGet() {
  return json_({ ok: true, service: 'Rotaract Secret Santa API' });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Invalid request.' });
  }

  // One request at a time, so two people can never draw the same name.
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
  } catch (err) {
    return json_({ ok: false, error: 'The server is busy. Please try again in a few seconds.' });
  }

  try {
    ensureSheets_();
    const fn = ROUTES[req.action];
    if (!fn) throw new Error('Unknown action.');
    return json_(Object.assign({ ok: true }, fn(req)));
  } catch (err) {
    return json_({ ok: false, error: (err && err.message) || String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** Run this once from the Apps Script editor to create the sheets and grant permissions. */
function setup() {
  ensureSheets_();
  MailApp.getRemainingDailyQuota();
  Logger.log('Setup complete. Sheets created and permissions granted.');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* Sheet access                                                       */
/* ------------------------------------------------------------------ */

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function ensureSheets_() {
  const ss = ss_();
  let p = ss.getSheetByName(SHEET_P);
  if (!p) {
    p = ss.insertSheet(SHEET_P);
    p.getRange(1, 1, p.getMaxRows(), P_HEADERS.length).setNumberFormat('@'); // keep text as text (phone zeros!)
    p.getRange(1, 1, 1, P_HEADERS.length).setValues([P_HEADERS]).setFontWeight('bold');
    p.setFrozenRows(1);
  }
  let s = ss.getSheetByName(SHEET_S);
  if (!s) {
    s = ss.insertSheet(SHEET_S);
    writeSettings_(DEFAULTS);
  }
}

function readSettings_() {
  const sh = ss_().getSheetByName(SHEET_S);
  const out = Object.assign({}, DEFAULTS);
  const last = sh.getLastRow();
  if (last >= 1) {
    sh.getRange(1, 1, last, 2).getValues().forEach(function (r) {
      if (r[0] !== '') out[String(r[0])] = String(r[1]);
    });
  }
  return out;
}

function writeSettings_(obj) {
  const sh = ss_().getSheetByName(SHEET_S);
  sh.clear();
  const rows = Object.keys(DEFAULTS).map(function (k) { return [k, String(obj[k])]; });
  const range = sh.getRange(1, 1, rows.length, 2);
  range.setNumberFormat('@');
  range.setValues(rows);
}

function parseGifts_(v) {
  if (!v) return null;
  try {
    const g = JSON.parse(String(v));
    return Array.isArray(g) ? g : null;
  } catch (e) {
    return null;
  }
}

/** 'list' = has gifts, 'none' = chose to skip the wish list, 'pending' = hasn't done this step yet. */
function listStatus_(p) {
  if (p.gifts && p.gifts.length) return 'list';
  return p.submittedAt ? 'none' : 'pending';
}

function readParticipants_() {
  const sh = ss_().getSheetByName(SHEET_P);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, P_HEADERS.length).getValues()
    .map(function (r, i) {
      return {
        row: i + 2,
        id: String(r[0] || ''),
        name: String(r[1] || ''),
        email: String(r[2] || ''),
        phone: String(r[3] || ''),
        gifts: parseGifts_(r[4]),
        submittedAt: String(r[5] || ''),
        drawnId: String(r[6] || ''),
        drawnAt: String(r[7] || ''),
        emailStatus: String(r[8] || '')
      };
    })
    .filter(function (p) { return p.id; });
}

function rowOf_(p) {
  return [
    p.id, p.name, p.email, p.phone, p.gifts ? JSON.stringify(p.gifts) : '',
    p.submittedAt || '', p.drawnId || '', p.drawnAt || '', p.emailStatus || ''
  ];
}

function saveParticipant_(p) {
  ss_().getSheetByName(SHEET_P).getRange(p.row, 1, 1, P_HEADERS.length).setValues([rowOf_(p)]);
}

function byName_(a, b) {
  return a.name.localeCompare(b.name);
}

/* ------------------------------------------------------------------ */
/* Shared helpers                                                     */
/* ------------------------------------------------------------------ */

function publicSettings_(s) {
  return {
    eventTitle: s.eventTitle,
    maxAmount: Number(s.maxAmount),
    currency: CURRENCY,
    drawOpen: s.drawOpen === 'true',
    giftCount: GIFT_COUNT
  };
}

function fmtMoney_(n) {
  return CURRENCY + ' ' + String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function cleanPhone_(v) {
  const raw = String(v || '').trim();
  if (!raw) return '';
  const compact = raw.replace(/[\s\-().]/g, '');
  if (!/^\+?\d{7,15}$/.test(compact)) {
    throw new Error('Please enter a valid contact number (digits only, e.g. 0771234567).');
  }
  return compact;
}

function cleanName_(v) {
  return String(v || '').trim().replace(/\s+/g, ' ');
}

function safeEq_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function newId_() {
  return 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Participant routes                                                 */
/* ------------------------------------------------------------------ */

/** Verifies "who is this?" using participantId + email. */
function auth_(req, bind) {
  const all = readParticipants_();
  const p = all.filter(function (x) { return x.id === String(req.participantId || ''); })[0];
  if (!p) throw new Error('We could not find that name. Please refresh the page and pick your name again.');

  const email = String(req.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error('Please enter a valid email address.');

  if (p.email) {
    if (p.email.toLowerCase() !== email) {
      throw new Error('That email does not match the one registered for this name. Please use the same email you used before, or contact the organiser.');
    }
  } else {
    if (!bind) throw new Error('Please log in again.');
    const clash = all.some(function (x) { return x.id !== p.id && x.email.toLowerCase() === email; });
    if (clash) throw new Error('This email is already used by another participant. Please use your own email.');
    p.email = email;
  }

  if (bind) {
    const phone = cleanPhone_(req.phone);
    if (phone) p.phone = phone;
    saveParticipant_(p);
  }
  return { p: p, all: all };
}

function stateFor_(p, all, s) {
  const out = {
    settings: publicSettings_(s),
    me: { id: p.id, name: p.name, email: p.email, phone: p.phone, gifts: p.gifts || [], submitted: !!p.submittedAt },
    drawn: null,
    popup: null
  };
  if (p.drawnId) {
    const t = all.filter(function (x) { return x.id === p.drawnId; })[0];
    if (t) {
      out.drawn = { name: t.name, gifts: t.gifts || [], listStatus: listStatus_(t), emailStatus: p.emailStatus };
      out.popup = { title: s.popupTitle, message: s.popupMessage };
    }
  }
  return out;
}

function routeConfig_() {
  const s = readSettings_();
  return {
    settings: publicSettings_(s),
    participants: readParticipants_().sort(byName_).map(function (p) { return { id: p.id, name: p.name }; })
  };
}

function routeLogin_(req) {
  const a = auth_(req, true);
  return stateFor_(a.p, a.all, readSettings_());
}

function routeSaveGifts_(req) {
  const a = auth_(req, false);
  const p = a.p;
  const s = readSettings_();
  if (p.drawnId) throw new Error('You have already drawn a name, so your wish list is locked.');

  // The wish list is optional: 0 to 5 gift ideas, names only (no prices). Blank rows are ignored.
  const items = Array.isArray(req.gifts) ? req.gifts : [];
  if (items.length > GIFT_COUNT) throw new Error('You can add up to ' + GIFT_COUNT + ' gifts.');

  const seen = {};
  const gifts = [];
  items.forEach(function (g, i) {
    const name = cleanName_(typeof g === 'string' ? g : g && g.name);
    if (!name) return;
    if (name.length > 80) throw new Error('Gift ' + (i + 1) + ': please keep it under 80 characters.');
    const key = name.toLowerCase();
    if (seen[key]) throw new Error('Gift ' + (i + 1) + ': please list different gifts.');
    seen[key] = true;
    gifts.push({ name: name });
  });

  p.gifts = gifts; // empty = "no wish list"
  p.submittedAt = new Date().toISOString();
  saveParticipant_(p);

  // Anyone who drew this person before they finished this step gets a follow-up email now.
  a.all.forEach(function (giver) {
    if (giver.drawnId === p.id && giver.emailStatus === 'awaiting-wishlist') {
      giver.emailStatus = sendDrawEmail_(giver, p, s, true);
      saveParticipant_(giver);
    }
  });

  return stateFor_(p, a.all, s);
}

function routeDraw_(req) {
  const a = auth_(req, false);
  const p = a.p;
  const all = a.all;
  const s = readSettings_();

  if (s.drawOpen !== 'true') throw new Error('The draw has not opened yet. Please check back soon!');
  if (p.drawnId) return Object.assign(stateFor_(p, all, s), { alreadyDrawn: true });
  if (all.length < 2) throw new Error('Not enough participants yet.');

  const taken = {};
  all.forEach(function (x) { if (x.drawnId) taken[x.drawnId] = true; });
  const givers = all.filter(function (x) { return !x.drawnId; });      // people still to draw
  const receivers = all.filter(function (x) { return !taken[x.id]; });  // names still in the hat

  // Never yourself, never a name that someone else already holds.
  let candidates = receivers.filter(function (x) { return x.id !== p.id; });

  // Dead-end guard: with two people left to draw, don't leave the very last person
  // facing only their own name.
  if (givers.length === 2) {
    const other = givers.filter(function (x) { return x.id !== p.id; })[0];
    candidates = candidates.filter(function (t) {
      const rest = receivers.filter(function (r) { return r.id !== t.id; })[0];
      return rest && rest.id !== other.id;
    });
  }
  if (!candidates.length) throw new Error('No names are available to draw right now. Please contact the organiser.');

  const target = candidates[Math.floor(Math.random() * candidates.length)];
  p.drawnId = target.id;
  p.drawnAt = new Date().toISOString();
  p.emailStatus = sendDrawEmail_(p, target, s, false);
  saveParticipant_(p);

  return Object.assign(stateFor_(p, all, s), { alreadyDrawn: false });
}

/* ------------------------------------------------------------------ */
/* Email                                                              */
/* ------------------------------------------------------------------ */

function esc_(v) {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Returns 'sent' | 'awaiting-wishlist' | 'failed'. */
function sendDrawEmail_(giver, target, s, followUp) {
  const status = listStatus_(target); // 'list' | 'none' | 'pending'
  const budget = fmtMoney_(Number(s.maxAmount));
  const tName = target.name;
  const subject = followUp
    ? (status === 'list' ? tName + '\'s wish list is ready' : 'Update about ' + tName) + ' – ' + s.eventTitle
    : 'Your Secret Santa match – ' + s.eventTitle;

  let headHtml, headText, listHtml, listText;
  if (status === 'list') {
    headHtml = '<strong>Their wish list</strong> (gift budget: up to ' + esc_(budget) + ')';
    headText = 'Their wish list (gift budget: up to ' + budget + '):';
    listHtml = '<ol style="padding-left:20px;margin:8px 0">' + target.gifts.map(function (g) {
      return '<li style="margin:6px 0">' + esc_(g.name) + '</li>';
    }).join('') + '</ol>';
    listText = target.gifts.map(function (g, i) { return (i + 1) + '. ' + g.name; }).join('\n');
  } else {
    headHtml = '<strong>Gift budget:</strong> up to ' + esc_(budget);
    headText = 'Gift budget: up to ' + budget;
    const msg = status === 'none'
      ? tName + ' did not add a wish list, so the gift is your choice. A thoughtful surprise is always welcome!'
      : tName + ' has not added a wish list yet. If they add one, we will email you again.';
    listHtml = '<p style="margin:8px 0;color:#7A6670"><em>' + esc_(msg) + '</em></p>';
    listText = msg;
  }

  const intro = followUp ? 'An update about your Secret Santa match, ' : 'Your draw is done! You are the Secret Santa for:';
  const introHtml = followUp ? esc_(intro) + '<strong>' + esc_(tName) + '</strong>:' : esc_(intro);
  const introText = followUp ? intro + tName + ':' : intro;

  const noteHtml = esc_(s.popupMessage).replace(/\n/g, '<br>');

  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;background:#FFF7F1;padding:24px">' +
    '<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #F1DCE4">' +
    '<div style="background:#D41367;color:#fff;padding:20px 24px"><div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;opacity:.85">Rotaract Club of University of Kelaniya</div>' +
    '<div style="font-size:22px;font-weight:bold;margin-top:4px">' + esc_(s.eventTitle) + '</div></div>' +
    '<div style="padding:24px;color:#2A1822;font-size:15px;line-height:1.5">' +
    '<p style="margin:0 0 12px">Hi ' + esc_(giver.name) + ',</p>' +
    '<p style="margin:0 0 8px">' + introHtml + '</p>' +
    '<div style="font-size:26px;font-weight:bold;color:#D41367;margin:6px 0 16px">' + esc_(tName) + '</div>' +
    '<p style="margin:0 0 4px">' + headHtml + '</p>' + listHtml +
    '<hr style="border:none;border-top:1px solid #F1DCE4;margin:18px 0">' +
    '<p style="margin:0;font-size:14px;color:#5b4651">' + noteHtml + '</p>' +
    '<p style="margin:16px 0 0;font-size:13px;color:#7A6670">Shh! Please don\'t share who you drew.</p>' +
    '</div></div></div>';

  const text =
    'Hi ' + giver.name + ',\n\n' + introText + '\n\n' + tName.toUpperCase() + '\n\n' +
    headText + '\n' + listText + '\n\n' +
    s.popupMessage + '\n\nShh! Please don\'t share who you drew.';

  try {
    MailApp.sendEmail({
      to: giver.email,
      subject: subject,
      body: text,
      htmlBody: html,
      name: 'Rotaract Secret Santa'
    });
    return status === 'pending' ? 'awaiting-wishlist' : 'sent';
  } catch (err) {
    return 'failed';
  }
}

/* ------------------------------------------------------------------ */
/* Admin routes                                                       */
/* ------------------------------------------------------------------ */

function requireAdmin_(req) {
  if (ADMIN_PASSWORD === 'CHANGE-ME-BEFORE-DEPLOYING') {
    throw new Error('Please set ADMIN_PASSWORD at the top of Code.gs, then redeploy.');
  }
  if (!safeEq_(String(req.password || ''), ADMIN_PASSWORD)) throw new Error('Incorrect admin password.');
}

function adminState_(message) {
  const all = readParticipants_();
  const s = readSettings_();
  const byId = {};
  const giverOf = {};
  all.forEach(function (p) { byId[p.id] = p; });
  all.forEach(function (p) { if (p.drawnId && byId[p.drawnId]) giverOf[p.drawnId] = p; });

  let quota = null;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e) { /* ignore */ }

  return {
    message: message || '',
    state: {
      settings: {
        eventTitle: s.eventTitle,
        maxAmount: Number(s.maxAmount),
        drawOpen: s.drawOpen === 'true',
        popupTitle: s.popupTitle,
        popupMessage: s.popupMessage
      },
      currency: CURRENCY,
      giftCount: GIFT_COUNT,
      mailQuota: quota,
      participants: all.map(function (p) {
        return {
          id: p.id, name: p.name, email: p.email, phone: p.phone,
          gifts: p.gifts && p.gifts.length ? p.gifts : null,
          skipped: listStatus_(p) === 'none',
          submittedAt: p.submittedAt, drawnAt: p.drawnAt, emailStatus: p.emailStatus,
          givesTo: p.drawnId && byId[p.drawnId] ? byId[p.drawnId].name : null,
          receivesFrom: giverOf[p.id] ? giverOf[p.id].name : null
        };
      })
    }
  };
}

function routeAdminState_(req) {
  requireAdmin_(req);
  return adminState_();
}

function parseNames_(text) {
  return String(text || '').split(/\r?\n/)
    .map(function (l) { return l.trim(); })
    .filter(Boolean)
    .map(function (line) {
      const parts = line.split(/\t|,/).map(function (x) { return x.trim(); });
      return { name: cleanName_(parts[0]), email: (parts[1] || '').toLowerCase(), phone: parts[2] || '' };
    })
    .filter(function (x) { return x.name; });
}

function routeAdminAdd_(req) {
  requireAdmin_(req);
  const rows = parseNames_(req.text);
  if (!rows.length) throw new Error('Please enter at least one name.');
  const existing = readParticipants_();
  if (existing.length + rows.length > 300) throw new Error('That would be too many participants (max 300).');

  const names = {};
  const emails = {};
  existing.forEach(function (p) {
    names[p.name.toLowerCase()] = true;
    if (p.email) emails[p.email.toLowerCase()] = true;
  });

  const sh = ss_().getSheetByName(SHEET_P);
  let added = 0;
  const skipped = [];
  rows.forEach(function (r) {
    if (names[r.name.toLowerCase()]) { skipped.push(r.name + ' (already in the list)'); return; }
    if (r.email && !EMAIL_RE.test(r.email)) { skipped.push(r.name + ' (invalid email)'); return; }
    if (r.email && emails[r.email]) { skipped.push(r.name + ' (email already used)'); return; }
    let phone = '';
    try { phone = cleanPhone_(r.phone); } catch (e) { skipped.push(r.name + ' (invalid phone)'); return; }
    sh.appendRow(rowOf_({ id: newId_(), name: r.name, email: r.email, phone: phone, gifts: null }));
    names[r.name.toLowerCase()] = true;
    if (r.email) emails[r.email] = true;
    added++;
  });

  let msg = 'Added ' + added + ' participant' + (added === 1 ? '' : 's') + '.';
  if (skipped.length) msg += ' Skipped: ' + skipped.join('; ') + '.';
  return adminState_(msg);
}

function routeAdminSettings_(req) {
  requireAdmin_(req);
  const cur = readSettings_();
  const max = Number(req.maxAmount);
  if (!isFinite(max) || max < 1 || max > 10000000) throw new Error('Please enter a valid maximum amount.');
  const next = Object.assign({}, cur, {
    eventTitle: String(req.eventTitle || cur.eventTitle).trim().slice(0, 100) || cur.eventTitle,
    maxAmount: String(Math.round(max)),
    drawOpen: req.drawOpen ? 'true' : 'false',
    popupTitle: String(req.popupTitle || '').trim().slice(0, 100),
    popupMessage: String(req.popupMessage || '').trim().slice(0, 2000)
  });
  writeSettings_(next);
  return adminState_('Settings saved.');
}

function findOr404_(id) {
  const all = readParticipants_();
  const p = all.filter(function (x) { return x.id === String(id || ''); })[0];
  if (!p) throw new Error('Participant not found.');
  return { p: p, all: all };
}

function routeAdminEdit_(req) {
  requireAdmin_(req);
  const f = findOr404_(req.id);
  const name = cleanName_(req.name);
  const email = String(req.email || '').trim().toLowerCase();
  const phone = cleanPhone_(req.phone);
  if (!name) throw new Error('Name cannot be empty.');
  if (email && !EMAIL_RE.test(email)) throw new Error('Invalid email address.');
  f.all.forEach(function (x) {
    if (x.id === f.p.id) return;
    if (x.name.toLowerCase() === name.toLowerCase()) throw new Error('Another participant already has that name.');
    if (email && x.email.toLowerCase() === email) throw new Error('Another participant already uses that email.');
  });
  f.p.name = name;
  f.p.email = email;
  f.p.phone = phone;
  saveParticipant_(f.p);
  return adminState_('Saved ' + name + '.');
}

function routeAdminResetDraw_(req) {
  requireAdmin_(req);
  const f = findOr404_(req.id);
  f.p.drawnId = '';
  f.p.drawnAt = '';
  f.p.emailStatus = '';
  saveParticipant_(f.p);
  return adminState_(f.p.name + '\'s draw was reset. They can draw again.');
}

function routeAdminResetAll_(req) {
  requireAdmin_(req);
  readParticipants_().forEach(function (p) {
    if (p.drawnId || p.drawnAt || p.emailStatus) {
      p.drawnId = '';
      p.drawnAt = '';
      p.emailStatus = '';
      saveParticipant_(p);
    }
  });
  return adminState_('All draws were reset.');
}

function routeAdminRemove_(req) {
  requireAdmin_(req);
  const f = findOr404_(req.id);
  if (f.all.some(function (x) { return x.drawnId; })) {
    throw new Error('The draw has already started. Use "Reset all draws" first, then remove the person.');
  }
  ss_().getSheetByName(SHEET_P).deleteRow(f.p.row);
  return adminState_('Removed ' + f.p.name + '.');
}

function routeAdminResend_(req) {
  requireAdmin_(req);
  const all = readParticipants_();
  const s = readSettings_();
  const byId = {};
  all.forEach(function (p) { byId[p.id] = p; });
  let sent = 0;
  let failed = 0;
  all.forEach(function (giver) {
    if (req.id && giver.id !== req.id) return;
    const t = giver.drawnId && byId[giver.drawnId];
    if (!t || !giver.email) return;
    giver.emailStatus = sendDrawEmail_(giver, t, s, false);
    saveParticipant_(giver);
    if (giver.emailStatus === 'failed') failed++; else sent++;
  });
  return adminState_('Emails sent: ' + sent + (failed ? ', failed: ' + failed : '') + '.');
}
