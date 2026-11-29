/* 저장소: IndexedDB 우선, 막히면 localStorage로 대체
   - 거래는 기기 브라우저 안에만 저장한다. 서버로 보내지 않는다.
   - 같은 행은 서명(signature)이 같으므로, 여러 파일을 다시 올려도 중복이 쌓이지 않는다. */

import { baseKeyOf } from './csv.js';

const DB_NAME = 'couple-ledger';
const DB_VER = 1;
const LS_KEY = 'couple-ledger.v1.tx';
const LS_META = 'couple-ledger.v1.meta';

let dbPromise = null;
let useFallback = false;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('no-idb')); return; }
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('tx')) {
        const st = db.createObjectStore('tx', { keyPath: 'key' });
        st.createIndex('date', 'date');
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('idb-open-failed'));
  }).catch((err) => {
    useFallback = true;
    return null;
  });
  return dbPromise;
}

function idbAll(db, store) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function idbWrite(db, store, items, mode = 'put') {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const it of items) os[mode](it);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function idbClear(db, store) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

function lsReadTx() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}
function lsWriteTx(arr) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch (e) {}
}

export async function loadAll() {
  const db = await openDb();
  if (!db || useFallback) return lsReadTx();
  try {
    const rows = await idbAll(db, 'tx');
    return rows;
  } catch (e) {
    useFallback = true;
    return lsReadTx();
  }
}

/** 기존 데이터에 없는 행만 더한다. { added, dup }
 *  같은 서명(날짜·금액·메모 등)이 여러 파일에 겹쳐 있으면 한 번만 담는다.
 *  한 파일 안에 똑같은 행이 두 번 있어도 그건 그대로 살린다. */
export async function mergeRows(rows) {
  const db = await openDb();
  const existing = await loadAll();
  const counts = new Map();
  for (const t of existing) {
    const b = t.base || baseKeyOf(t);
    counts.set(b, (counts.get(b) || 0) + 1);
  }

  const groups = new Map();
  rows.forEach((r, idx) => {
    const b = baseKeyOf(r);
    if (!groups.has(b)) groups.set(b, { rows: [], srcCounts: new Map() });
    const g = groups.get(b);
    const src = r._src || 'batch';
    g.rows.push({ row: r, src });
    g.srcCounts.set(src, (g.srcCounts.get(src) || 0) + 1);
  });

  const add = [];
  let dup = 0;
  for (const [b, g] of groups) {
    const have = counts.get(b) || 0;
    const perFileMax = Math.max(0, ...g.srcCounts.values());
    const target = Math.max(have, perFileMax);
    const need = target - have;
    if (need <= 0) { dup += g.rows.length; continue; }
    // 가장 많이 담긴 파일에서 먼저 채운다
    const ordered = g.rows.slice().sort((x, y) => {
      const cx = g.srcCounts.get(x.src);
      const cy = g.srcCounts.get(y.src);
      return cy - cx;
    });
    for (let i = 0; i < need && i < ordered.length; i++) {
      const clean = { ...ordered[i].row };
      delete clean._src;
      add.push({ ...clean, base: b, key: b + '-' + (have + i) });
    }
    dup += Math.max(0, g.rows.length - Math.min(need, ordered.length));
  }
  if (!add.length) return { added: 0, dup };
  if (!db || useFallback) {
    const next = existing.concat(add);
    lsWriteTx(next);
    return { added: add.length, dup };
  }
  await idbWrite(db, 'tx', add);
  return { added: add.length, dup };
}

export async function clearTx() {
  const db = await openDb();
  if (!db || useFallback) { lsWriteTx([]); return true; }
  await idbClear(db, 'tx');
  return true;
}

export async function getMeta() {
  const db = await openDb();
  if (!db || useFallback) {
    try { return JSON.parse(localStorage.getItem(LS_META) || '{}') || {}; } catch (e) { return {}; }
  }
  try {
    const rows = await idbAll(db, 'meta');
    const out = {};
    for (const r of rows) out[r.k] = r.v;
    return out;
  } catch (e) {
    return {};
  }
}

export async function setMeta(patch) {
  const db = await openDb();
  if (!db || useFallback) {
    let cur = {};
    try { cur = JSON.parse(localStorage.getItem(LS_META) || '{}') || {}; } catch (e) {}
    const next = { ...cur, ...patch };
    try { localStorage.setItem(LS_META, JSON.stringify(next)); } catch (e) {}
    return next;
  }
  const items = Object.keys(patch).map((k) => ({ k, v: patch[k] }));
  await idbWrite(db, 'meta', items);
  return patch;
}

/**
 * 백업 JSON — 기록과 함께 기기에 입력한 월 가계소득(만원)도 담는다.
 * extra: { monthlyIncome: { '2026-11': 650, ... } }
 */
export function buildBackup(rows, extra) {
  const sorted = rows.slice().sort((a, b) =>
    a.date === b.date ? (a.amount - b.amount) : (a.date < b.date ? -1 : 1)
  );
  const total = sorted.reduce((s, r) => s + r.amount, 0);
  const dates = sorted.map((r) => r.date);
  const income = sanitizeIncome(extra && extra.monthlyIncome);
  const out = {
    app: 'couple-ledger',
    appName: '우리집 가계부',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    count: sorted.length,
    total,
    period: {
      from: dates.length ? dates[0].slice(0, 7) : null,
      to: dates.length ? dates[dates.length - 1].slice(0, 7) : null,
    },
    transactions: sorted.map((r) => ({
      date: r.date,
      type: r.type,
      writer: r.writer,
      subject: r.subject,
      category: r.category,
      pay: r.pay,
      memo: r.memo,
      amount: r.amount,
    })),
  };
  if (Object.keys(income).length) out.monthlyIncome = income;
  return out;
}

/** 월별 소득 지도 정리 — 'YYYY-MM' 키와 0 이상의 숫자만 남긴다 */
export function sanitizeIncome(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [m, v] of Object.entries(raw)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) continue;
    const n = Number(v);
    if (!isFinite(n) || n < 0) continue;
    out[m] = Math.round(n * 100) / 100;
  }
  return out;
}
