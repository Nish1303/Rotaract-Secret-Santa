/* Shared helpers: API calls, DOM builder, toast, snow */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};

  window.isConfigured = function () {
    return CFG.API_URL && CFG.API_URL.indexOf('PASTE_') !== 0;
  };

  // Works out WHY a request failed so the error message can say what to fix.
  async function diagnose() {
    const url = String(CFG.API_URL || '').trim();
    if (!/^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/.test(url)) {
      return 'Setup problem: the URL in assets/js/config.js is not a valid Web app URL. It must look like ' +
        'https://script.google.com/macros/s/XXXX/exec (ending in /exec, inside the quotes, no spaces). ' +
        'In Apps Script use Deploy → Manage deployments and copy the Web app URL.';
    }
    try {
      await fetch(url, { mode: 'no-cors' });
    } catch (e) {
      return 'Your device cannot reach script.google.com. Check your internet, and turn off any VPN, ad-blocker, ' +
        'school/office firewall or "data saver" for this site, then try again.';
    }
    return 'Google answered, but the website is not allowed to read the reply. Fix: in Apps Script open ' +
      'Deploy → Manage deployments → Edit, set "Who has access" to "Anyone" (not "Anyone with Google account"), ' +
      'choose "New version" and Deploy. If you use a school/work Google account, public web apps are often blocked — ' +
      'create the sheet and script with a personal @gmail.com account instead.';
  }

  // Apps Script web apps accept "simple" CORS requests, so we send JSON as text/plain
  // (no preflight needed) and read the JSON reply.
  window.api = async function api(action, payload) {
    if (!window.isConfigured()) throw new Error('The website is not connected to its backend yet (see README step 3).');
    let res;
    try {
      res = await fetch(CFG.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action: action }, payload || {}))
      });
    } catch (e) {
      throw new Error(await diagnose());
    }
    let data;
    try { data = await res.json(); } catch (e) { throw new Error('Unexpected reply from the server. Please try again.'); }
    if (!data.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  };

  // el('div', {class:'x', onclick: fn}, 'text', childNode)  — always uses textContent, never innerHTML.
  window.el = function el(tag, props) {
    const node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      const v = props[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    const add = function (kid) {
      if (kid === null || kid === undefined || kid === false) return;
      if (Array.isArray(kid)) return kid.forEach(add);
      node.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
    };
    for (let i = 2; i < arguments.length; i++) add(arguments[i]);
    return node;
  };

  window.fmtMoney = function (n, cur) {
    return (cur || 'Rs.') + ' ' + Number(n).toLocaleString('en-US');
  };

  window.setBusy = function (btn, busy, text) {
    if (!btn) return;
    if (busy) { btn.dataset.label = btn.textContent; btn.disabled = true; if (text) btn.textContent = text; }
    else { btn.disabled = false; if (btn.dataset.label) btn.textContent = btn.dataset.label; }
  };

  let toastTimer;
  window.toast = function (msg) {
    let t = document.getElementById('toast');
    if (!t) { t = window.el('div', { class: 'toast', id: 'toast', role: 'status' }); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 4200);
  };

  window.showAlert = function (sel, msg, kind) {
    const n = document.querySelector(sel);
    if (!n) return;
    if (!msg) { n.hidden = true; n.textContent = ''; return; }
    n.className = 'alert ' + (kind === 'ok' ? 'alert-ok' : kind === 'info' ? 'alert-info' : 'alert-err');
    n.textContent = msg; n.hidden = false;
  };

  window.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  // Gentle snowfall (skipped for reduced-motion users via CSS)
  window.makeSnow = function () {
    const box = document.querySelector('.snow');
    if (!box) return;
    for (let i = 0; i < 26; i++) {
      const f = document.createElement('i');
      const s = 4 + Math.random() * 6;
      f.style.cssText = 'left:' + Math.random() * 100 + '%;width:' + s + 'px;height:' + s + 'px;opacity:' + (0.4 + Math.random() * 0.5) +
        ';animation-duration:' + (9 + Math.random() * 14) + 's;animation-delay:-' + Math.random() * 20 + 's;--dx:' + (Math.random() * 80 - 40) + 'px';
      box.appendChild(f);
    }
  };

  // Tiny confetti burst
  window.confetti = function () {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.createElement('canvas');
    c.id = 'confetti';
    c.width = window.innerWidth; c.height = window.innerHeight;
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    const colors = ['#D41367', '#F7A81B', '#FFD27A', '#FF6FA5', '#ffffff'];
    const bits = [];
    for (let i = 0; i < 140; i++) {
      bits.push({
        x: c.width / 2, y: c.height * 0.35,
        vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 3,
        s: 5 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        c: colors[(Math.random() * colors.length) | 0]
      });
    }
    let frames = 0;
    (function tick() {
      ctx.clearRect(0, 0, c.width, c.height);
      bits.forEach(function (b) {
        b.vy += 0.38; b.x += b.vx; b.y += b.vy; b.r += b.vr;
        ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.r);
        ctx.fillStyle = b.c; ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
        ctx.restore();
      });
      if (++frames < 170) requestAnimationFrame(tick); else c.remove();
    })();
  };

  document.addEventListener('DOMContentLoaded', window.makeSnow);
})();
