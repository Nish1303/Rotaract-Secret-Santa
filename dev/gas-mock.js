'use strict';
/**
 * Minimal in-memory stand-in for Google Apps Script services, so the real
 * backend/Code.gs can run locally (dev server + tests). Not used in production.
 */
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function makeSheet() {
  const data = [];
  const sheet = {
    getLastRow() {
      for (let i = data.length - 1; i >= 0; i--) {
        if ((data[i] || []).some((v) => v !== '' && v !== undefined)) return i + 1;
      }
      return 0;
    },
    getMaxRows: () => 1000,
    appendRow(row) { data[sheet.getLastRow()] = row.slice(); },
    deleteRow(r) { data.splice(r - 1, 1); },
    clear() { data.length = 0; },
    setFrozenRows() {},
    getRange(r, c, nr = 1, nc = 1) {
      const range = {
        getValues() {
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = [];
            for (let j = 0; j < nc; j++) {
              const v = (data[r - 1 + i] || [])[c - 1 + j];
              row.push(v === undefined ? '' : v);
            }
            out.push(row);
          }
          return out;
        },
        setValues(vals) {
          vals.forEach((row, i) => {
            data[r - 1 + i] = data[r - 1 + i] || [];
            row.forEach((v, j) => { data[r - 1 + i][c - 1 + j] = v; });
          });
          return range;
        },
        setNumberFormat: () => range,
        setFontWeight: () => range
      };
      return range;
    }
  };
  return sheet;
}

/**
 * @param {{adminPassword?: string, onMail?: (m:object)=>void, failMail?: ()=>boolean}} opts
 */
function createBackend(opts = {}) {
  const sheets = {};
  const mails = [];
  const ctx = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (n) => sheets[n] || null,
        insertSheet: (n) => (sheets[n] = makeSheet())
      })
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s) => ({ getContent: () => s, setMimeType() { return this; } })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    MailApp: {
      sendEmail(m) {
        if (opts.failMail && opts.failMail(m)) throw new Error('mail failed');
        mails.push(m);
        if (opts.onMail) opts.onMail(m);
      },
      getRemainingDailyQuota: () => 100 - mails.length
    },
    Utilities: { getUuid: () => crypto.randomUUID() },
    Logger: { log: () => {} }
  };
  vm.createContext(ctx);
  let code = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
  if (opts.adminPassword) {
    code = code.replace(/const ADMIN_PASSWORD = '[^']*';/, `const ADMIN_PASSWORD = '${opts.adminPassword}';`);
  }
  vm.runInContext(code, ctx);

  function call(action, payload = {}) {
    const out = vm.runInContext('doPost', ctx)({ postData: { contents: JSON.stringify({ action, ...payload }) } });
    return JSON.parse(out.getContent());
  }
  return { call, mails, sheets };
}

module.exports = { createBackend };
