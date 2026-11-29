/* 잠금 항목 전용 비공개 시트(#l=) 연동
   - 부부 공동 가계부(#s=)와 백업 파일에는 절대 섞지 않는다. 잠금 항목만 다룬다.
   - 앱 코드에는 어떤 시트 주소나 /exec 주소도 들어 있지 않다.
     링크의 #l= 값이나 사용자가 붙여넣은 값으로만 받아 이 기기 브라우저에만 보관한다.
   - 읽기는 JSONP(action=load), 쓰기는 POST(text/plain)로 보낸다.
     쓰기 응답은 브라우저가 가려 주므로(no-cors) 보낸 뒤 다시 읽어 확인한다.
   - 받아온 기록은 id 기준으로 합치고, 기기에 있는 기록을 지우거나 덮지 않는다. */

const KEY = 'couple_ledger_secret_sheet_url_v1';
const HASH_KEYS = ['l', 'lock', 'secret'];

function isUrl(u) {
  return typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u);
}

export function getSecretSheetUrl() {
  try {
    const v = localStorage.getItem(KEY);
    return isUrl(v) ? v : null;
  } catch (e) { return null; }
}

export function setSecretSheetUrl(url) {
  if (!isUrl(url)) return false;
  try { localStorage.setItem(KEY, String(url).trim()); return true; } catch (e) { return false; }
}

export function clearSecretSheetUrl() {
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
export function normalizeSecretSheetUrl(raw) {
  if (!raw) return null;
  let v = String(raw).trim();
  if (v.startsWith('#')) v = v.slice(1);
  const eq = v.indexOf('=');
  if (eq > 0 && HASH_KEYS.indexOf(v.slice(0, eq).toLowerCase()) >= 0) v = v.slice(eq + 1);
  if (!v) return null;
  if (isUrl(v)) return v;
  try {
    const dec = decodeURIComponent(v);
    if (isUrl(dec)) return dec;
  } catch (e) {}
  try {
    const dec = b64decode(v);
    if (isUrl(dec)) return dec;
  } catch (e) {}
  return null;
}

/** 지금 주소창의 #l=... (?l=...) 에서 잠금 시트 주소를 읽는다.
 *  찾으면 저장하고, 주소창에서는 그 값만 지운다(#s= 같은 다른 값은 그대로 둔다). */
export function captureSecretSheetFromLocation() {
  if (typeof location === 'undefined') return null;
  let found = null;

  const hash = (location.hash || '').replace(/^#/, '');
  let keptHash = '';
  if (hash) {
    const parts = hash.split('&');
    const keep = [];
    for (const p of parts) {
      const eq = p.indexOf('=');
      const k = eq < 0 ? '' : p.slice(0, eq).toLowerCase();
      if (!found && eq >= 0 && HASH_KEYS.indexOf(k) >= 0) {
        const v = normalizeSecretSheetUrl(p.slice(eq + 1));
        if (v) { found = v; continue; }
      }
      keep.push(p);
    }
    keptHash = keep.join('&');
  }

  let keptSearch = null;
  if (!found && location.search) {
    try {
      const sp = new URLSearchParams(location.search);
      for (const k of HASH_KEYS) {
        if (sp.has(k)) {
          const v = normalizeSecretSheetUrl(sp.get(k));
          if (v) { found = v; sp.delete(k); keptSearch = sp.toString(); break; }
        }
      }
    } catch (e) {}
  }

  if (!found) return null;
  setSecretSheetUrl(found);

  try {
    const u = new URL(location.href);
    if (keptSearch !== null) u.search = keptSearch;
    u.hash = keptHash ? '#' + keptHash : '';
    const clean = u.pathname + (u.search || '') + (keptHash ? '#' + keptHash : '');
    history.replaceState(null, '', clean);
  } catch (e) {}

  return found;
}

/** 이 기기에서 다시 열 수 있는 잠금 전용 링크 */
export function buildSecretSheetLink(url) {
  const base = location.origin + location.pathname;
  return base + '#l=' + b64encode(url);
}

/* ---------- 주고받기 ---------- */

function jsonp(url, params, timeoutMs) {
  return new Promise((resolve, reject) => {
    const cb = 'clSecCb' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const qs = Object.keys(params || {}).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
    const s = document.createElement('script');
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; cleanup(); reject(new Error('시간이 초과됐어요')); } }, timeoutMs || 12000);
    function cleanup() {
      clearTimeout(timer);
      try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      if (s.parentNode) s.parentNode.removeChild(s);
    }
    window[cb] = (data) => { if (done) return; done = true; cleanup(); resolve(data); };
    s.onerror = () => { if (done) return; done = true; cleanup(); reject(new Error('잠금 시트에 연결하지 못했어요')); };
    s.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + (qs ? qs + '&' : '') + 'callback=' + cb;
    document.body.appendChild(s);
  });
}

function toWire(r) {
  return {
    id: String(r.id || ''),
    date: String(r.date || ''),
    amount: Math.round(Number(r.amount) || 0),
    cat: String(r.category || r.cat || '기타'),
    memo: String(r.memo || ''),
    createdAt: String(r.createdAt || ''),
    updatedAt: String(r.updatedAt || ''),
  };
}

function fromWire(r) {
  const date = String(r.date || '').slice(0, 10);
  const amount = Math.round(Number(r.amount));
  if (date.length !== 10 || !isFinite(amount) || amount <= 0) return null;
  return {
    id: String(r.id || '').trim() || ('s' + Math.random().toString(36).slice(2, 10)),
    date,
    amount,
    category: String(r.cat || r.category || '기타'),
    memo: String(r.memo || '').slice(0, 40),
    subject: '',
    writer: '',
    secret: true,
    createdAt: String(r.createdAt || ''),
    updatedAt: String(r.updatedAt || ''),
  };
}

/** 시트에서 잠금 항목을 읽어 온다. { rows, count } — 실패는 throw. */
export async function pullSecretSheet(url) {
  if (!isUrl(url)) throw new Error('시트 주소를 확인해 주세요');
  const res = await jsonp(url, { action: 'load' });
  if (!res || res.ok === false) throw new Error((res && res.error) || '시트에서 불러오지 못했어요');
  const list = Array.isArray(res.rows) ? res.rows : [];
  const rows = [];
  for (const r of list) {
    const clean = fromWire(r);
    if (clean) rows.push(clean);
  }
  return { rows, count: rows.length };
}

/** 잠금 항목 전체를 시트에 보낸다(전체 교체). forceEmpty 없이 빈 목록은 서버가 막는다. */
export async function pushSecretSheet(url, rows, opts = {}) {
  if (!isUrl(url)) throw new Error('시트 주소를 확인해 주세요');
  const payload = {
    action: 'save',
    app: 'couple-ledger-secret',
    rows: (rows || []).map(toWire),
    forceEmpty: !!opts.forceEmpty,
  };
  await fetch(url, {
    method: 'POST',
    mode: 'no-cors',
    cache: 'no-store',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  return { sent: payload.rows.length };
}

/** 두 목록을 id 기준으로 합친다. 기기에 있는 기록을 지우지 않고, 같은 id는 더 최근 것을 남긴다. */
export function mergeSecretRows(local, remote) {
  const byId = new Map();
  for (const r of (remote || [])) {
    if (r && r.id) byId.set(r.id, r);
  }
  let addedFromSheet = 0;
  const out = [];
  for (const r of (local || [])) {
    if (!r || !r.id) continue;
    const other = byId.get(r.id);
    if (other) {
      const mine = r.updatedAt || '';
      const theirs = other.updatedAt || '';
      out.push(theirs > mine ? { ...r, ...other, secret: true } : r);
      byId.delete(r.id);
    } else {
      out.push(r);
    }
  }
  for (const r of byId.values()) {
    out.push({ ...r, secret: true });
    addedFromSheet += 1;
  }
  out.sort((a, b) => (a.date === b.date ? (a.amount - b.amount) : (a.date < b.date ? 1 : -1)));
  return { rows: out, addedFromSheet };
}
