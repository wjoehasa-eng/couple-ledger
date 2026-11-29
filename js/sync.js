/* 원탭 연결(#s=) 동기화
   - 앱 안에는 어떤 서버 주소도 들어 있지 않다.
   - 링크의 #s= 값(base64url 또는 base64로 감싼 https 주소)만 읽어 쓰고,
     한 번 읽은 주소는 이 기기 브라우저(localStorage)에만 보관한다.
   - 받아온 기록은 IndexedDB에 합치고(중복 제거), 기존 기록을 지우거나 덮지 않는다. */

import { mergeRows, buildBackup, sanitizeIncome } from './store.js';
import { parseBackup } from './csv.js';

const KEY = 'couple_ledger_sync_url_v1';
const HASH_KEYS = ['s', 'sync'];

/* ---------- 주소 읽기/쓰기 ---------- */

function isHttps(u) {
  return typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u);
}

export function getSyncUrl() {
  try {
    const v = localStorage.getItem(KEY);
    return isHttps(v) ? v : null;
  } catch (e) { return null; }
}

export function setSyncUrl(url) {
  if (!isHttps(url)) return false;
  try { localStorage.setItem(KEY, url); return true; } catch (e) { return false; }
}

export function clearSyncUrl() {
  try { localStorage.removeItem(KEY); } catch (e) {}
}

function b64decode(s) {
  let t = String(s).replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(String(str));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 링크에 담긴 값 하나를 https 주소로 풀어 본다. 못 풀면 null. */
export function normalizeSyncUrl(raw) {
  if (!raw) return null;
  let v = String(raw).trim();
  if (v.startsWith('#')) v = v.slice(1);
  const eq = v.indexOf('=');
  if (eq > 0 && HASH_KEYS.indexOf(v.slice(0, eq).toLowerCase()) >= 0) v = v.slice(eq + 1);
  if (!v) return null;

  if (isHttps(v)) return v;

  try {
    const dec = decodeURIComponent(v);
    if (isHttps(dec)) return dec;
  } catch (e) {}

  try {
    const dec = b64decode(v);
    if (isHttps(dec)) return dec;
  } catch (e) {}

  return null;
}

/** 지금 주소창의 #s=... 또는 ?s=... 에서 연결 주소를 읽는다.
 *  찾으면 저장하고, 주소창에서는 지운다(연결 해제 뒤 새로고침해도 되살아나지 않게). */
export function captureFromLocation() {
  if (typeof location === 'undefined') return null;
  let found = null;

  const hash = (location.hash || '').replace(/^#/, '');
  if (hash) {
    const parts = hash.split('&');
    for (const p of parts) {
      const eq = p.indexOf('=');
      if (eq < 0) continue;
      const k = p.slice(0, eq).toLowerCase();
      if (HASH_KEYS.indexOf(k) >= 0) {
        found = normalizeSyncUrl(p.slice(eq + 1));
        if (found) break;
      }
    }
  }

  if (!found && location.search) {
    try {
      const sp = new URLSearchParams(location.search);
      for (const k of HASH_KEYS) {
        if (sp.has(k)) {
          found = normalizeSyncUrl(sp.get(k));
          if (found) break;
        }
      }
    } catch (e) {}
  }

  if (!found) return null;
  setSyncUrl(found);

  try {
    const u = new URL(location.href);
    u.hash = '';
    for (const k of HASH_KEYS) u.searchParams.delete(k);
    const clean = u.pathname + (u.search || '');
    history.replaceState(null, '', clean);
  } catch (e) {}

  return found;
}

/** 이 기기에서 다시 열 수 있는 연결 링크 */
export function buildSyncLink(url) {
  const base = location.origin + location.pathname;
  return base + '#s=' + b64encode(url);
}

/* ---------- 주고받기 ---------- */

/** 연결된 주소에서 기록을 받아 로컬에 합친다.
 *  월별 소득은 받아온 값과 이 기기 값을 더한다(이 기기에서 직접 넣은 값이 우선).
 *  { added, dup, count, income, error } — 네트워크 오류는 throw. */
export async function pullSync(url) {
  const res = await fetch(url, { cache: 'no-store', credentials: 'omit', mode: 'cors' });
  if (!res.ok) throw new Error(`연결에 실패했어요 (${res.status})`);
  const text = await res.text();
  const body = (text || '').trim();
  if (!body || body === 'null') return { added: 0, dup: 0, count: 0, income: null };

  const parsed = parseBackup(body);
  const income = parsed.monthlyIncome || {};
  if (!parsed.rows.length) {
    return { added: 0, dup: 0, count: 0, income, error: parsed.error || '받아온 기록이 없어요' };
  }
  const merged = await mergeRows(parsed.rows);
  return { ...merged, count: parsed.rows.length, income };
}

/** 이 기기의 전체 기록을 연결된 주소로 보낸다(백업 JSON 그대로).
 *  월별 소득도 같이 보내 다른 기기가 같은 금액을 보게 한다.
 *  빈 기록으로는 보내지 않는다 — 다른 기기 기록을 지우지 않기 위해서. */
export async function pushSync(url, rows, monthlyIncome) {
  if (!rows || !rows.length) return { ok: false, reason: 'empty' };
  const backup = buildBackup(rows, { monthlyIncome: sanitizeIncome(monthlyIncome) });
  const res = await fetch(url, {
    method: 'PUT',
    cache: 'no-store',
    credentials: 'omit',
    mode: 'cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(backup),
  });
  if (!res.ok) throw new Error(`보내지 못했어요 (${res.status})`);
  return { ok: true, count: backup.count };
}
