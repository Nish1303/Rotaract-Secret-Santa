/* Participant flow: details -> wish list -> draw -> result */
(function () {
  'use strict';

  const $ = function (s) { return document.querySelector(s); };
  const SESSION_KEY = 'rss_session';

  const S = {
    settings: { maxAmount: 1000, currency: 'Rs.', giftCount: 5, drawOpen: true, eventTitle: '' },
    participants: [],
    creds: null,   // { participantId, email, phone }
    me: null,
    drawn: null,
    popup: null
  };

  /* ---------- views ---------- */
  function show(name) {
    document.querySelectorAll('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + name; });
    const stepOf = { login: 1, wishlist: 2, draw: 3, result: 4 }[name] || 0;
    document.querySelectorAll('#steps li').forEach(function (li) {
      const n = Number(li.dataset.step);
      li.className = n < stepOf ? 'done' : n === stepOf ? 'active' : '';
    });
    $('#steps').hidden = name === 'loading';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function applySettings(s) {
    if (!s) return;
    S.settings = s;
    document.querySelectorAll('.maxAmount').forEach(function (n) { n.textContent = fmtMoney(s.maxAmount, s.currency); });
    $('#giftCount').textContent = s.giftCount;
    if (s.eventTitle) { $('#eventTitle').textContent = s.eventTitle; document.title = s.eventTitle; }
  }

  function applyState(res) {
    applySettings(res.settings);
    S.me = res.me;
    S.drawn = res.drawn;
    S.popup = res.popup;
  }

  function route() {
    if (S.drawn) return showResult(false);
    if (S.me && S.me.submitted) return showDraw();
    return showWishlist();
  }

  /* ---------- step 1: login ---------- */
  function fillNames() {
    const sel = $('#nameSelect');
    sel.textContent = '';
    sel.appendChild(el('option', { value: '', text: S.participants.length ? 'Select your name…' : 'No names yet — ask the organiser' }));
    S.participants.forEach(function (p) { sel.appendChild(el('option', { value: p.id, text: p.name })); });
  }

  function saveSession() { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(S.creds)); } catch (e) { /* private mode */ } }
  function clearSession() { try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ } }

  function logout() {
    clearSession();
    S.creds = S.me = S.drawn = S.popup = null;
    $('#email').value = ''; $('#phone').value = ''; $('#nameSelect').value = '';
    showAlert('#loginError', '');
    show('login');
  }

  $('#loginForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    showAlert('#loginError', '');
    const participantId = $('#nameSelect').value;
    const email = $('#email').value.trim();
    const phone = $('#phone').value.trim();
    if (!participantId) return showAlert('#loginError', 'Please select your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showAlert('#loginError', 'Please enter a valid email address.');
    const btn = $('#loginBtn');
    setBusy(btn, true, 'Checking…');
    try {
      const res = await api('login', { participantId: participantId, email: email, phone: phone });
      S.creds = { participantId: participantId, email: email, phone: phone };
      saveSession();
      applyState(res);
      route();
    } catch (err) {
      showAlert('#loginError', err.message);
    } finally { setBusy(btn, false); }
  });

  /* ---------- step 2: wish list ---------- */
  function buildGiftRows() {
    const box = $('#giftRows');
    box.textContent = '';
    for (let i = 0; i < S.settings.giftCount; i++) {
      box.appendChild(
        el('div', { class: 'gift-row' },
          el('span', { class: 'num', text: String(i + 1) }),
          el('input', { type: 'text', maxlength: '80', 'data-k': 'name', placeholder: 'Gift idea ' + (i + 1) + ' (e.g. scented candle)', 'aria-label': 'Gift ' + (i + 1) }),
          el('div', { class: 'price-wrap' },
            el('span', { text: S.settings.currency }),
            el('input', { type: 'number', inputmode: 'numeric', min: '1', max: String(S.settings.maxAmount), step: '1', 'data-k': 'price', placeholder: 'Price', 'aria-label': 'Price of gift ' + (i + 1) })
          )
        )
      );
    }
  }

  function showWishlist() {
    buildGiftRows();
    const rows = document.querySelectorAll('#giftRows .gift-row');
    const g = (S.me && S.me.gifts) || [];
    rows.forEach(function (row, i) {
      if (g[i]) {
        row.querySelector('[data-k=name]').value = g[i].name;
        row.querySelector('[data-k=price]').value = g[i].price;
      }
    });
    showAlert('#wishError', '');
    show('wishlist');
  }

  $('#giftRows').addEventListener('input', function (e) {
    if (e.target.dataset.k === 'price') {
      const v = Number(e.target.value);
      e.target.classList.toggle('invalid', e.target.value !== '' && (v > S.settings.maxAmount || v < 1));
    }
  });

  $('#wishForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    showAlert('#wishError', '');
    const gifts = [];
    const seen = {};
    const rows = document.querySelectorAll('#giftRows .gift-row');
    for (let i = 0; i < rows.length; i++) {
      const name = rows[i].querySelector('[data-k=name]').value.trim().replace(/\s+/g, ' ');
      const priceRaw = rows[i].querySelector('[data-k=price]').value;
      const price = Number(priceRaw);
      if (!name) return showAlert('#wishError', 'Gift ' + (i + 1) + ': please enter a gift.');
      if (priceRaw === '' || !isFinite(price) || price < 1) return showAlert('#wishError', 'Gift ' + (i + 1) + ': please enter an approximate price.');
      if (price > S.settings.maxAmount) return showAlert('#wishError', 'Gift ' + (i + 1) + ': the price must be ' + fmtMoney(S.settings.maxAmount, S.settings.currency) + ' or less.');
      if (seen[name.toLowerCase()]) return showAlert('#wishError', 'Gift ' + (i + 1) + ': please list ' + rows.length + ' different gifts.');
      seen[name.toLowerCase()] = true;
      gifts.push({ name: name, price: price });
    }
    const btn = $('#wishBtn');
    setBusy(btn, true, 'Saving…');
    try {
      const res = await api('saveGifts', Object.assign({}, S.creds, { gifts: gifts }));
      applyState(res);
      toast('Wish list saved ✔');
      route();
    } catch (err) {
      showAlert('#wishError', err.message);
    } finally { setBusy(btn, false); }
  });

  /* ---------- step 3: draw ---------- */
  async function showDraw() {
    $('#drawHello').textContent = 'Hi ' + S.me.name.split(' ')[0] + '! Ready to draw?';
    const ol = $('#myList');
    ol.textContent = '';
    (S.me.gifts || []).forEach(function (g) {
      ol.appendChild(el('li', {}, g.name + ' ', el('span', { class: 'p', text: '— ' + fmtMoney(g.price, S.settings.currency) })));
    });
    $('#shuffleBox').hidden = true;
    showAlert('#drawError', '');
    setDrawOpen(S.settings.drawOpen);
    show('draw');
    // refresh the open/closed flag in case the organiser changed it
    try {
      const cfg = await api('config');
      applySettings(cfg.settings);
      setDrawOpen(cfg.settings.drawOpen);
    } catch (e) { /* keep what we have */ }
  }

  function setDrawOpen(open) {
    $('#drawBtn').disabled = !open;
    $('#drawClosed').hidden = open;
  }

  $('#editListBtn').addEventListener('click', showWishlist);

  let shuffleTimer;
  function startShuffle() {
    const box = $('#shuffleBox');
    const pool = S.participants.map(function (p) { return p.name; });
    box.hidden = false;
    shuffleTimer = setInterval(function () {
      box.textContent = pool[(Math.random() * pool.length) | 0] || '…';
    }, 80);
  }
  function stopShuffle() { clearInterval(shuffleTimer); $('#shuffleBox').hidden = true; }

  $('#drawBtn').addEventListener('click', async function () {
    const btn = $('#drawBtn');
    showAlert('#drawError', '');
    btn.disabled = true;
    startShuffle();
    const t0 = Date.now();
    try {
      const res = await api('draw', S.creds);
      await sleep(Math.max(0, 2600 - (Date.now() - t0))); // let the shuffle play
      stopShuffle();
      applyState(res);
      showResult(!res.alreadyDrawn);
    } catch (err) {
      stopShuffle();
      showAlert('#drawError', err.message);
      btn.disabled = false;
    }
  });

  /* ---------- result ---------- */
  function showResult(fresh) {
    const d = S.drawn;
    $('#resultName').textContent = d.name;
    $('#resultBudget').textContent = 'up to ' + fmtMoney(S.settings.maxAmount, S.settings.currency);
    const ol = $('#resultList');
    ol.textContent = '';
    const hasList = d.gifts && d.gifts.length;
    (d.gifts || []).forEach(function (g) {
      ol.appendChild(el('li', {}, g.name + ' ', el('span', { class: 'p', text: '— ' + fmtMoney(g.price, S.settings.currency) })));
    });
    ol.hidden = !hasList;
    $('#resultPending').hidden = !!hasList;

    const mail = $('#resultMail');
    if (d.emailStatus === 'failed') mail.textContent = '⚠️ We could not email you — please screenshot this page or ask the organiser to resend.';
    else mail.textContent = '📧 We\'ve emailed these details to ' + S.me.email + '.';

    show('result');
    if (fresh) {
      confetti();
      setTimeout(openMessage, 1900);
    }
  }

  function openMessage() {
    if (!S.popup) return;
    $('#msgTitle').textContent = S.popup.title || 'A message from the organisers';
    $('#msgBody').textContent = S.popup.message || '';
    const dlg = $('#msgDialog');
    if (!dlg.open) dlg.showModal();
  }
  $('#showMsgBtn').addEventListener('click', openMessage);
  $('#msgClose').addEventListener('click', function () { $('#msgDialog').close(); });
  $('#msgDialog').addEventListener('click', function (e) { if (e.target === e.currentTarget) e.currentTarget.close(); });

  document.querySelectorAll('[data-action=switch]').forEach(function (b) { b.addEventListener('click', logout); });

  /* ---------- boot ---------- */
  (async function init() {
    if (!isConfigured()) {
      $('#setupBanner').hidden = false;
      $('#view-loading').hidden = true;
      show('login');
      fillNames();
      return;
    }
    try {
      const cfg = await api('config');
      applySettings(cfg.settings);
      S.participants = cfg.participants;
      fillNames();
    } catch (err) {
      show('login');
      showAlert('#loginError', err.message);
      return;
    }
    // resume a session in this browser tab
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { /* ignore */ }
    if (saved && saved.participantId) {
      try {
        const res = await api('login', saved);
        S.creds = saved;
        applyState(res);
        $('#nameSelect').value = saved.participantId;
        return route();
      } catch (e) { clearSession(); }
    }
    show('login');
  })();
})();
