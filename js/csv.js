/* BuBoo 가계부 CSV 파서
   실제 내보내기 파일의 특성:
   - 머리글: 날짜,입금/출금,입력자,주체,카테고리,지불 방식,메모,금액
   - 메모에 쉼표가 그대로 들어가 칸이 늘어나거나, 줄바꿈이 들어가 두 줄로 쪼개진 행이 있음
   - 그래서 ①날짜로 시작하지 않는 줄은 앞 행에 이어 붙이고,
     ②메모는 7번째 칸부터 금액 앞까지 모두 합치고, ③금액은 마지막 숫자 칸으로 읽는다. */

import { hash32 } from './util.js';

const HEADER_HINT = /날짜\s*,\s*입금/;

export function signatureOf(t) {
  return [t.date, t.type, t.writer, t.subject, t.category, t.pay, t.memo, t.amount].join('\u001f');
}

export function baseKeyOf(t) {
  return 't' + hash32(signatureOf(t));
}

/** 구분(입금/출금)을 뺀 서명 — 예전에 '입금'을 '지출'로 잘못 저장한 행을 찾아 고칠 때 쓴다. */
export function signatureNoType(t) {
  return [t.date, t.writer, t.subject, t.category, t.pay, t.memo, t.amount].join('\u001f');
}

export function baseKeyNoType(t) {
  return 't' + hash32(signatureNoType(t));
}

/**
 * 입금/출금 칸의 값을 앱의 구분(수입/지출)으로 정리한다.
 * 내보내기 파일에는 '입금·출금'으로 적히는 경우가 많아 '수입'만 보면 입금 행이 모두 지출이 된다.
 * 모르는 값은 지출로 둔다(예전 자료와 똑같이 다룸).
 */
export function normType(raw, fallback = '지출') {
  const s = String(raw == null ? '' : raw).trim();
  if (/^(수입|입금|수입금|income|in)$/i.test(s)) return '수입';
  if (/^(지출|출금|expense|out)$/i.test(s)) return '지출';
  return fallback;
}

function parseAmount(raw) {
  if (raw == null) return NaN;
  const s = String(raw).replace(/[₩원\s]/g, '').replace(/,/g, '');
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Math.round(Number(s));
}

function parseDate(raw) {
  const s = String(raw).trim();
  let m = s.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (!m) m = s.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!y || !mo || !d || mo > 12 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const DATE_LINE = /^\d{4}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일/;
const DATE_LINE2 = /^\d{4}[-./]\d{1,2}[-./]\d{1,2}/;

/**
 * CSV 문자열 → { rows, skipped, detected }
 * rows: { date, type, writer, subject, category, pay, memo, amount }
 */
export function parseCsv(text) {
  const clean = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = clean.split('\n');
  const records = [];
  let cur = null;
  let headerSeen = false;
  let skipped = 0;

  const flush = () => {
    if (cur != null && cur.length) records.push(cur);
    cur = null;
  };

  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    if (!headerSeen && HEADER_HINT.test(t)) { headerSeen = true; continue; }
    if (DATE_LINE.test(t) || DATE_LINE2.test(t)) {
      flush();
      cur = line;
    } else if (cur != null) {
      // 메모 안의 줄바꿈: 앞 줄에 이어 붙인다
      cur += '\u0000' + line;
    } else {
      skipped++;
    }
  }
  flush();

  const rows = [];
  for (const rec of records) {
    const parts = rec.split(',');
    if (parts.length < 7) { skipped++; continue; }
    const date = parseDate(parts[0]);
    if (!date) { skipped++; continue; }

    // 금액: 뒤에서부터 숫자가 되는 칸을 찾는다
    let amtIdx = parts.length - 1;
    let amount = parseAmount(parts[amtIdx]);
    while (!isFinite(amount) && amtIdx > 6) {
      amtIdx--;
      amount = parseAmount(parts[amtIdx]);
    }
    if (!isFinite(amount)) { skipped++; continue; }

    const memo = parts.slice(6, amtIdx).join(',').replace(/\u0000/g, ' ').replace(/\s+/g, ' ').trim();
    const type = (parts[1] || '').trim() || '지출';
    rows.push({
      date,
      type: normType(type),
      writer: (parts[2] || '').trim(),
      subject: (parts[3] || '').trim() || '미지정',
      category: (parts[4] || '').trim() || '기타',
      pay: (parts[5] || '').trim() || '기타',
      memo: memo || (parts[4] || '').trim() || '지출',
      amount: Math.abs(amount),
    });
  }
  return { rows, skipped };
}

/** JSON 백업의 한 행을 검증해 내부 레코드로 정규화 */
export function normalizeBackupRow(r) {
  if (!r || typeof r !== 'object') return null;
  const date = parseDate(r.date || r['날짜']);
  const amount = parseAmount(r.amount != null ? r.amount : r['금액']);
  if (!date || !isFinite(amount) || amount < 0) return null;
  const type = normType(r.type || r['입금/출금']);
  return {
    date,
    type,
    writer: String(r.writer || r['입력자'] || '').trim(),
    subject: String(r.subject || r['주체'] || '미지정').trim() || '미지정',
    category: String(r.category || r['카테고리'] || '기타').trim() || '기타',
    pay: String(r.pay || r['지불 방식'] || '기타').trim() || '기타',
    memo: String(r.memo || r['메모'] || '지출').replace(/\s+/g, ' ').trim(),
    amount: Math.round(Math.abs(amount)),
  };
}

export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) {
    return { rows: [], error: 'JSON 파일을 읽을 수 없어요. 백업 파일이 맞는지 확인해 주세요.' };
  }
  const list = Array.isArray(data) ? data : (data.transactions || data.rows || data.data);
  if (!Array.isArray(list)) {
    return { rows: [], error: '백업 파일 형식이 아니에요. 이 앱에서 내보낸 JSON인지 확인해 주세요.' };
  }
  const rows = [];
  let skipped = 0;
  for (const r of list) {
    const n = normalizeBackupRow(r);
    if (n) rows.push(n); else skipped++;
  }
  const monthlyIncome = normalizeIncomeMap(!Array.isArray(data) ? data.monthlyIncome : null);
  return { rows, skipped, monthlyIncome, error: rows.length ? null : '복원할 거래가 없어요. 기존 데이터는 그대로 두었습니다.' };
}

/** 백업의 월별 소득 지도 — 잘못된 키·값은 버린다 */
export function normalizeIncomeMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [m, v] of Object.entries(raw)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) continue;
    const n = Number(v);
    if (!isFinite(n) || n < 0) continue;
    out[m] = n;
  }
  return out;
}
