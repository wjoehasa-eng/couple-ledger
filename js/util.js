/* 공통 포맷 · DOM 도우미 */

export const KRW = new Intl.NumberFormat('ko-KR');

export function won(n) {
  return KRW.format(Math.round(n || 0)) + '원';
}

/** 축·배지용 짧은 표기: 1,234,567 → 123.5만 */
export function man(n) {
  const v = Math.round(n || 0);
  if (Math.abs(v) >= 100000000) {
    const eok = v / 100000000;
    return (Math.abs(eok) >= 10 ? Math.round(eok) : Math.round(eok * 10) / 10).toLocaleString('ko-KR') + '억';
  }
  if (Math.abs(v) >= 10000) {
    const m = v / 10000;
    return (Math.abs(m) >= 100 ? Math.round(m) : Math.round(m * 10) / 10).toLocaleString('ko-KR') + '만';
  }
  return KRW.format(v) + '원';
}

export function pct(x, digits = 0) {
  if (!isFinite(x)) return '–';
  return (x * 100).toFixed(digits) + '%';
}

export function signed(n) {
  const v = Math.round(n || 0);
  return (v > 0 ? '+' : v < 0 ? '−' : '') + KRW.format(Math.abs(v));
}

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

const MONTH_LABEL = (m) => {
  const [y, mm] = m.split('-');
  return `${y}.${mm}`;
};

export function monthLabel(m) {
  return MONTH_LABEL(m);
}

export function monthLabelKo(m) {
  const [y, mm] = m.split('-');
  return `${y}년 ${Number(mm)}월`;
}

export function dateLabel(iso) {
  const [y, m, d] = iso.split('-');
  return `${Number(y)}년 ${Number(m)}월 ${Number(d)}일`;
}

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export function dowLabel(iso) {
  const d = new Date(iso + 'T00:00:00');
  return DOW[d.getDay()];
}

export function addMonths(m, delta) {
  const [y, mm] = m.split('-').map(Number);
  const idx = y * 12 + (mm - 1) + delta;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12 + 12) % 12 + 1;
  return `${ny}-${String(nm).padStart(2, '0')}`;
}

export function monthsBetween(a, b) {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by * 12 + bm) - (ay * 12 + am);
}

export function monthSpanList(from, to) {
  const out = [];
  if (!from || !to) return out;
  let cur = from;
  let guard = 0;
  while (cur <= to && guard++ < 600) {
    out.push(cur);
    cur = addMonths(cur, 1);
  }
  return out;
}

/** 색상 팔레트 (데이터에 등장하는 순서대로 배정) */
export const PALETTE = ['#3182F6', '#FF8A3D', '#00C2A8', '#7C5CFF', '#FF5C8A', '#FFC342', '#4FB0FF', '#33C27F', '#B98AFF', '#FF7A7A'];

export function colorAt(i) {
  return PALETTE[i % PALETTE.length];
}

export function debounce(fn, ms = 180) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function hash32(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** 금액 입력(만원 단위) 파싱 */
export function toNumber(v) {
  const n = Number(String(v).replace(/[^0-9.-]/g, ''));
  return isFinite(n) ? n : 0;
}

export function download(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
