/* Admin panel */
(function () {
  'use strict';

  const $ = function (s) { return document.querySelector(s); };
  const KEY = 'rss_admin_pw';
  const S = { pw: null, data: null, open: {}, editId: null };

  /* ---------- API ---------- */
  async function call(action, payload, opts) {
    const res = await api(action, Object.assign({ password: S.pw }, payload || {}));
    S.data = res.state;
    render();
    if (res.message && !(opts && opts.quiet)) flash(res.message);
    return res;
  }

  function flash(msg) { showAlert('#flashErr', ''); showAlert('#flash', msg, 'ok'); clearTimeout(flash.t); flash.t = setTimeout(function () { showAlert('#flash', ''); }, 7000); }
  function flashErr(msg) { showAlert('#flash', ''); showAlert('#flashErr', msg); }
  async function guard(btn, label, fn) {
    setBusy(btn, true, label);
    showAlert('#flashErr', '');
    try { await fn(); } catch (e) { flashErr(e.message); } finally { setBusy(btn, false); }
  }

  /* ---------- login ---------- */
  function setLoggedIn(on) {
    $('#loginCard').hidden = on;
    $('#dash').hidden = !on;
    $('#logoutBtn').hidden = !on;
  }

  $('#loginForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    showAlert('#loginError', '');
    S.pw = $('#pw').value;
    const btn = $('#loginBtn');
    setBusy(btn, true, 'Checking…');
    try {
      await call('adminState', {}, { quiet: true });
      try { sessionStorage.setItem(KEY, S.pw); } catch (x) { /* ignore */ }
      setLoggedIn(true);
    } catch (err) {
      S.pw = null;
      showAlert('#loginError', err.message);
    } finally { setBusy(btn, false); }
  });

  $('#logoutBtn').addEventListener('click', function () {
    try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    S.pw = S.data = null;
    $('#pw').value = '';
    setLoggedIn(false);
  });

  /* ---------- tabs ---------- */
  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (x) { x.classList.toggle('active', x === t); });
      document.querySelectorAll('.tabpane').forEach(function (p) { p.hidden = p.id !== 'tab-' + t.dataset.tab; });
    });
  });

  /* ---------- render ---------- */
  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function badge(text, kind) { return el('span', { class: 'badge b-' + kind, text: text }); }

  function statusBadges(p) {
    const out = [];
    out.push(p.gifts ? badge('Wish list ✔', 'ok') : p.skipped ? badge('No wish list (skipped)', 'wait') : badge('Wish list pending', 'wait'));
    out.push(document.createTextNode(' '));
    if (p.givesTo) {
      out.push(badge('Drawn ✔', 'ok'));
      const m = { sent: ['Email sent', 'ok'], 'awaiting-wishlist': ['Email sent · they haven\'t finished the wish step', 'warn'], failed: ['Email failed', 'err'] }[p.emailStatus];
      if (m) { out.push(document.createTextNode(' ')); out.push(badge(m[0], m[1])); }
    } else {
      out.push(badge('Not drawn', 'wait'));
    }
    return out;
  }

  function matches(p) {
    const q = $('#search').value.trim().toLowerCase();
    if (q && (p.name + ' ' + p.email + ' ' + p.phone).toLowerCase().indexOf(q) < 0) return false;
    switch ($('#filter').value) {
      case 'nolist': return !p.gifts;
      case 'notdrawn': return !p.givesTo;
      case 'drawn': return !!p.givesTo;
      case 'mailproblem': return p.emailStatus === 'failed' || p.emailStatus === 'awaiting-wishlist';
      default: return true;
    }
  }

  function render() {
    const d = S.data;
    if (!d) return;
    const cur = d.currency;
    const list = d.participants;
    const withList = list.filter(function (p) { return p.gifts; }).length;
    const drawn = list.filter(function (p) { return p.givesTo; }).length;

    // stats
    const stats = $('#stats');
    stats.textContent = '';
    [
      [list.length, 'Participants'],
      [withList + ' / ' + list.length, 'Wish lists saved'],
      [drawn + ' / ' + list.length, 'Names drawn'],
      [d.settings.drawOpen ? 'Open' : 'Closed', 'Draw status'],
      [fmtMoney(d.settings.maxAmount, cur), 'Max per gift']
    ].forEach(function (s) { stats.appendChild(el('div', { class: 'stat' }, el('b', { text: String(s[0]) }), el('span', { text: s[1] }))); });

    // table
    const tbody = $('#rows');
    tbody.textContent = '';
    let shown = 0;
    list.forEach(function (p, i) {
      if (!matches(p)) return;
      shown++;
      const contact = el('td', {},
        p.email ? el('div', { text: p.email }) : el('div', { class: 'muted', text: '— not registered —' }),
        p.phone ? el('div', { class: 'muted small', text: p.phone }) : null
      );
      const wl = el('td', {},
        p.gifts
          ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { S.open[p.id] = !S.open[p.id]; render(); } }, (S.open[p.id] ? 'Hide' : 'View') + ' (' + p.gifts.length + ')')
          : el('span', { class: 'muted', text: p.skipped ? 'Skipped' : '—' })
      );
      const actions = el('td', {}, el('div', { class: 'actions' },
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { openEdit(p); } }, 'Edit'),
        p.givesTo ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { resetDraw(p); } }, 'Reset draw') : null,
        el('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: function () { removeP(p); } }, 'Remove')
      ));
      tbody.appendChild(el('tr', {},
        el('td', { class: 'muted', text: String(i + 1) }),
        el('td', {}, el('strong', { text: p.name })),
        contact, wl,
        el('td', {}, statusBadges(p)),
        el('td', {}, p.givesTo ? el('span', {}, el('span', { class: 'arrow', text: '→ ' }), el('strong', { text: p.givesTo })) : el('span', { class: 'muted', text: '—' })),
        el('td', {}, p.receivesFrom ? p.receivesFrom : el('span', { class: 'muted', text: '—' })),
        actions
      ));
      if (S.open[p.id] && p.gifts) {
        const ol = el('ol', { class: 'list', style: 'margin:0' });
        p.gifts.forEach(function (g) { ol.appendChild(el('li', { text: g.name })); });
        tbody.appendChild(el('tr', { class: 'detail' }, el('td', {}), el('td', { colspan: '7' },
          el('div', { class: 'small muted', text: 'Wish list saved ' + fmtDate(p.submittedAt) }), ol)));
      }
    });
    $('#rowsEmpty').hidden = shown > 0;

    // settings form (only refresh fields when the user isn't mid-edit in that tab)
    if (!render.settingsFilled || !$('#tab-settings').contains(document.activeElement)) {
      $('#setTitle').value = d.settings.eventTitle;
      $('#setMax').value = d.settings.maxAmount;
      $('#setOpen').checked = d.settings.drawOpen;
      $('#setPopTitle').value = d.settings.popupTitle;
      $('#setPopMsg').value = d.settings.popupMessage;
      $('#curLabel').textContent = cur;
      render.settingsFilled = true;
    }

    $('#quotaLine').textContent = d.mailQuota !== null
      ? 'Emails left today (Google limit): ' + d.mailQuota + '. Free Gmail allows about 100 per day; Google Workspace allows far more.'
      : '';
  }

  ['search', 'filter'].forEach(function (id) { $('#' + id).addEventListener('input', render); });

  /* ---------- actions ---------- */
  $('#refreshBtn').addEventListener('click', function () { guard($('#refreshBtn'), 'Refreshing…', function () { return call('adminState', {}, { quiet: true }); }); });

  $('#addBtn').addEventListener('click', function () {
    guard($('#addBtn'), 'Adding…', async function () {
      await call('adminAdd', { text: $('#namesText').value });
      $('#namesText').value = '';
      document.querySelector('[data-tab=people]').click();
    });
  });

  $('#saveSettingsBtn').addEventListener('click', function () {
    guard($('#saveSettingsBtn'), 'Saving…', function () {
      return call('adminSettings', {
        eventTitle: $('#setTitle').value,
        maxAmount: $('#setMax').value,
        drawOpen: $('#setOpen').checked,
        popupTitle: $('#setPopTitle').value,
        popupMessage: $('#setPopMsg').value
      });
    });
  });

  $('#resendBtn').addEventListener('click', function () {
    if (!confirm('Send the draw email again to everyone who has drawn?')) return;
    guard($('#resendBtn'), 'Sending…', function () { return call('adminResend', {}); });
  });

  $('#resetAllBtn').addEventListener('click', function () {
    const word = prompt('This clears EVERY draw so people can draw again.\nType RESET to confirm.');
    if (word !== 'RESET') return;
    guard($('#resetAllBtn'), 'Resetting…', function () { return call('adminResetAll', {}); });
  });

  function resetDraw(p) {
    if (!confirm('Reset ' + p.name + '\'s draw? They will be able to draw again.')) return;
    guard(null, '', function () { return call('adminResetDraw', { id: p.id }); });
  }
  function removeP(p) {
    if (!confirm('Remove ' + p.name + ' from the list?')) return;
    guard(null, '', function () { return call('adminRemove', { id: p.id }); });
  }

  /* ---------- edit dialog ---------- */
  function openEdit(p) {
    S.editId = p.id;
    $('#edName').value = p.name;
    $('#edEmail').value = p.email;
    $('#edPhone').value = p.phone;
    showAlert('#edError', '');
    $('#editDialog').showModal();
  }
  $('#edCancel').addEventListener('click', function () { $('#editDialog').close(); });
  $('#edSave').addEventListener('click', async function () {
    const btn = $('#edSave');
    setBusy(btn, true, 'Saving…');
    showAlert('#edError', '');
    try {
      await call('adminEdit', { id: S.editId, name: $('#edName').value, email: $('#edEmail').value, phone: $('#edPhone').value });
      $('#editDialog').close();
    } catch (e) { showAlert('#edError', e.message); } finally { setBusy(btn, false); }
  });

  /* ---------- CSV ---------- */
  $('#csvBtn').addEventListener('click', function () {
    if (!S.data) return;
    const cur = S.data.currency;
    const esc = function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const rows = [['Name', 'Email', 'Phone', 'Gives a gift to', 'Gets a gift from', 'Wish list', 'Email status']];
    S.data.participants.forEach(function (p) {
      rows.push([
        p.name, p.email, p.phone, p.givesTo || '', p.receivesFrom || '',
        (p.gifts || []).map(function (g, i) { return (i + 1) + '. ' + g.name; }).join('  '),
        p.emailStatus
      ]);
    });
    const csv = '﻿' + rows.map(function (r) { return r.map(esc).join(','); }).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'secret-santa-draw.csv';
    document.body.appendChild(a); a.click(); a.remove();
  });

  /* ---------- boot ---------- */
  (async function init() {
    if (!isConfigured()) { $('#setupBanner').hidden = false; return; }
    let saved = null;
    try { saved = sessionStorage.getItem(KEY); } catch (e) { /* ignore */ }
    if (saved) {
      S.pw = saved;
      try { await call('adminState', {}, { quiet: true }); setLoggedIn(true); }
      catch (e) { S.pw = null; try { sessionStorage.removeItem(KEY); } catch (x) { /* ignore */ } }
    }
  })();
})();
