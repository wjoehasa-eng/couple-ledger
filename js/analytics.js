/* 집계 로직 (화면과 분리된 순수 함수) */

import { addMonths, monthsBetween, monthSpanList } from './util.js';

export const PERIODS = [
  { id: 'M1', label: '1개월', months: 1 },
  { id: 'M3', label: '3개월', months: 3 },
  { id: 'Y1', label: '1년', months: 12 },
  { id: 'ALL', label: '전체', months: null },
  { id: 'CUSTOM', label: '기간 지정', months: null, custom: true },
];

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 수입(입금) 행인지 — 소비 통계에서는 빼고 센다 */
export function isIncome(r) {
  return !!r && r.type === '수입';
}

/** 지출 행만 — 수입·입금 행은 소비 합계·순위·추이에서 빼야 숫자가 맞는다 */
export function expensesOnly(rows) {
  return (rows || []).filter((r) => r.type !== '수입');
}

/** 'YYYY-MM' 형식인지 */
export function isMonth(v) {
  return typeof v === 'string' && MONTH_RE.test(v);
}

/** 고정적으로 매달 나가는 항목 — 큰 지출로 세지 않는다 */
export const FIXED_CATEGORIES = ['주거비', '공과금', '통신', '보험'];

export function dataBounds(rows) {
  if (!rows.length) return { min: null, max: null };
  let min = rows[0].date.slice(0, 7);
  let max = min;
  for (const r of rows) {
    const m = r.date.slice(0, 7);
    if (m < min) min = m;
    if (m > max) max = m;
  }
  return { min, max };
}

/** 기간 지정의 기본값 — 마지막 달에서 최근 6개월 */
export function defaultCustomRange(bounds) {
  if (!bounds || !bounds.max) return { from: null, to: null };
  const to = bounds.max;
  const from = addMonths(to, -5);
  return { from: from < bounds.min ? bounds.min : from, to };
}

/** 저장된 기간 지정 값을 기록 범위 안으로 다듬는다 (from <= to 보장) */
export function normalizeCustomRange(custom, bounds) {
  const base = defaultCustomRange(bounds);
  if (!base.to) return base;
  let from = isMonth(custom && custom.from) ? custom.from : base.from;
  let to = isMonth(custom && custom.to) ? custom.to : base.to;
  if (from > to) { const t = from; from = to; to = t; }
  if (from < bounds.min) from = bounds.min;
  if (to > bounds.max) to = bounds.max;
  if (from > to) from = to;
  return { from, to };
}

/** period: M1 | M3 | Y1 | ALL | CUSTOM. CUSTOM이면 custom({ from, to })을 쓴다. */
export function periodRange(period, bounds, custom) {
  if (!bounds.max) return { from: null, to: null };
  if (period === 'CUSTOM') return normalizeCustomRange(custom, bounds);
  const def = PERIODS.find((p) => p.id === period) || PERIODS.find((p) => p.id === 'ALL');
  if (!def.months) return { from: bounds.min, to: bounds.max };
  const to = bounds.max;
  const from = addMonths(to, -(def.months - 1));
  return { from: from < bounds.min ? bounds.min : from, to };
}

export function filterRange(rows, from, to) {
  if (!from || !to) return [];
  return rows.filter((r) => {
    const m = r.date.slice(0, 7);
    return m >= from && m <= to;
  });
}

export function monthCount(rows) {
  const set = new Set();
  for (const r of rows) set.add(r.date.slice(0, 7));
  return set.size;
}

export function summarize(rows) {
  let total = 0;
  const spend = expensesOnly(rows);
  for (const r of spend) total += r.amount;
  const months = monthCount(rows);
  return {
    total,
    count: spend.length,
    months,
    monthlyAvg: months ? total / months : 0,
  };
}

export function splitRecurring(rows, threshold, exempt = FIXED_CATEGORIES) {
  const exemptSet = new Set(exempt);
  const regular = [];
  const oneOff = [];
  for (const r of expensesOnly(rows)) {
    if (r.amount >= threshold && !exemptSet.has(r.category)) oneOff.push(r);
    else regular.push(r);
  }
  return { regular, oneOff };
}

export function groupSum(rows, keyFn) {
  const map = new Map();
  for (const r of rows) {
    const k = keyFn(r) || '미지정';
    if (!map.has(k)) map.set(k, { name: k, total: 0, count: 0 });
    const g = map.get(k);
    g.total += r.amount;
    g.count += 1;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export function monthlySeries(rows, from, to) {
  const months = monthSpanList(from, to);
  const map = new Map();
  for (const m of months) map.set(m, { month: m, total: 0, count: 0, cats: new Map() });
  for (const r of expensesOnly(rows)) {
    const m = r.date.slice(0, 7);
    const g = map.get(m);
    if (!g) continue;
    g.total += r.amount;
    g.count += 1;
    g.cats.set(r.category, (g.cats.get(r.category) || 0) + r.amount);
  }
  return months.map((m) => {
    const g = map.get(m);
    let top = null;
    for (const [name, total] of g.cats) if (!top || total > top.total) top = { name, total };
    return { month: m, total: g.total, count: g.count, top };
  });
}

function normMemo(m) {
  return String(m || '')
    .toLowerCase()
    .replace(/\d+\s*월/g, '')
    .replace(/\d+/g, '')
    .replace(/[\s()[\]{}.,·\-_/\\'"~!@#$%^&*+=?:;]/g, '');
}

/** 메모에서 날짜 표기(2026년, 8월)만 떼어 낸 표시용 라벨 */
function cleanMemoLabel(memo) {
  return String(memo || '')
    .replace(/(^|\s)\d{4}\s*(년|\.)\s*/g, ' ')
    .replace(/(^|\s)\d{1,2}\s*월(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 같은 메모 묶음의 대표 라벨 — 날짜가 붙은 표기보다 깔끔한 표기를 고르고, 여러 건이면 건수를 붙인다. */
function memoLabel(variants, count) {
  let best = null;
  for (const [raw, n] of variants) {
    const trimmed = String(raw == null ? '' : raw).trim();
    const clean = cleanMemoLabel(trimmed);
    const label = clean || trimmed;
    const key = [clean && clean !== trimmed ? 1 : 0, -n, label.length];
    const better = !best
      || key[0] < best.key[0]
      || (key[0] === best.key[0] && key[1] < best.key[1])
      || (key[0] === best.key[0] && key[1] === best.key[1] && key[2] < best.key[2]);
    if (better) best = { key, label };
  }
  const label = best ? best.label : '';
  if (!label) return '메모 없음';
  return count > 1 ? `${label} · ${count}건` : label;
}

/**
 * 카테고리별 집계.
 * opts.mode = 'clean' 이면 저장된 원본은 그대로 두고 9개 생활 그룹으로 묶어서 센다.
 * opts.from / opts.to 를 주면 추이(trend)를 그 기간 전체 개월로 만든다.
 */
export function categoryStats(rows, months, opts = {}) {
  const grouped = opts.mode === 'clean';
  const src = expensesOnly(rows);       /* 수입 행은 카테고리 순위·비중에서 뺀다 */
  const map = new Map();
  for (const r of src) {
    const key = grouped ? householdGroup(r) : r.category;
    if (!map.has(key)) {
      map.set(key, { name: key, total: 0, count: 0, memos: new Map(), monthly: new Map() });
    }
    const g = map.get(key);
    g.total += r.amount;
    g.count += 1;
    const mk = normMemo(r.memo) || String(r.memo || '');
    let cur = g.memos.get(mk);
    if (!cur) { cur = { variants: new Map(), total: 0, count: 0 }; g.memos.set(mk, cur); }
    cur.total += r.amount;
    cur.count += 1;
    cur.variants.set(r.memo, (cur.variants.get(r.memo) || 0) + 1);
    const m = r.date.slice(0, 7);
    g.monthly.set(m, (g.monthly.get(m) || 0) + r.amount);
  }
  const total = src.reduce((s, r) => s + r.amount, 0) || 1;
  const out = [...map.values()].map((g) => {
    const memos = [...g.memos.values()]
      .sort((a, b) => b.total - a.total)
      .slice(0, 5)
      .map((m) => ({ memo: memoLabel(m.variants, m.count), total: m.total, count: m.count }));
    const monthsList = [...g.monthly.keys()].sort();
    let span = [];
    if (opts.from && opts.to) span = monthSpanList(opts.from, opts.to);
    else if (monthsList.length) span = monthSpanList(monthsList[0], monthsList[monthsList.length - 1]).slice(-12);
    const trend = span.map((m) => g.monthly.get(m) || 0);
    return {
      name: g.name,
      total: g.total,
      count: g.count,
      share: g.total / total,
      monthlyAvg: months ? g.total / months : 0,
      memos,
      trend,
      trendFrom: span[0] || null,
      trendTo: span[span.length - 1] || null,
      trendMonths: span.length,
    };
  });
  out.sort((a, b) => b.total - a.total);
  return out;
}

/* ---------- 생활 그룹 분류 ----------
   저장된 원본 카테고리·메모는 바꾸지 않고, 화면에서만 9개 생활 그룹으로 묶는다.
   특정 인물·병원·업체 이름 같은 개인 정보는 규칙에 쓰지 않는다. */
export const HOUSEHOLD_GROUPS = [
  '주거·관리비',
  '장보기·생필품',
  '외식·카페',
  '아이 교육·돌봄',
  '의료·건강',
  '교통·차량',
  '여행·여가',
  '의류·미용·생활',
  '기타·가전',
];

const CAT_HOUSING = new Set(['주거비', '공과금']);
const CAT_HEALTH = new Set(['건강']);
const CAT_KID = new Set(['교육', '첫만남이용권']);
const CAT_TRANS = new Set(['교통']);
const CAT_LEISURE = new Set(['여행', '문화', '오락', '취미']);
const CAT_LIFE = new Set(['패션', '미용', '선물', '통신', '보험', '회비', '회사']);
const CAT_DINING = new Set(['식비', '카페', '술', '데이트']);
const CAT_GROCERY = new Set(['생필품', '편의점']);

const RE_HOUSING = /관리비|지방세|전기|수도|가스/;
const RE_GROCERY = /마트|쿠팡|이마트|트레이더스|다이소|생수|기저귀|물티슈|세제/;
const RE_FOOD_OUT = /김밥|국밥|치킨|피자|식당|분식|백반|국수|칼국수|돈까스|돈가스|버거|떡볶이|순대|족발|보쌈|찜닭|삼겹|초밥|스시|사발면|찐빵|반찬|맥도날드|서브웨이|스타벅스|투썸|메가커피|컴포즈|이디야|빽다방|설빙/;
const RE_KID = /수영|축구|태권도|학원|유치원|어린이집|교재|학습지|레슨|도서|책/;
const RE_HEALTH = /병원|의원|치과|소아과|약국|진료|조리원|영양제|처방|한약|약값/;
const RE_CAR = /주유|주차|하이패스|톨비|세차|정비|카시트|택시|버스|지하철/;

/** 메모에 약·병원 신호가 있는지 (계약·예약·약속 같은 단어는 걸러 낸다) */
function looksMedical(memo) {
  if (RE_HEALTH.test(memo)) return true;
  return memo.includes('약') && !/계약|예약|약속/.test(memo);
}

/** 한 건을 9개 생활 그룹 중 하나로 분류한다 */
export function householdGroup(r) {
  const cat = r.category;
  const memo = String(r.memo || '');
  if (CAT_HOUSING.has(cat)) return '주거·관리비';
  if (CAT_HEALTH.has(cat)) return '의료·건강';
  if (CAT_KID.has(cat)) return '아이 교육·돌봄';
  if (CAT_TRANS.has(cat)) return '교통·차량';
  if (CAT_LEISURE.has(cat)) return '여행·여가';
  if (CAT_LIFE.has(cat)) return '의류·미용·생활';
  if (CAT_DINING.has(cat)) return '외식·카페';
  if (looksMedical(memo)) return '의료·건강';
  if (CAT_GROCERY.has(cat)) return RE_FOOD_OUT.test(memo) ? '외식·카페' : '장보기·생필품';
  if (RE_HOUSING.test(memo)) return '주거·관리비';
  if (RE_GROCERY.test(memo)) return '장보기·생필품';
  if (RE_FOOD_OUT.test(memo)) return '외식·카페';
  if (RE_KID.test(memo)) return '아이 교육·돌봄';
  if (RE_CAR.test(memo)) return '교통·차량';
  return '기타·가전';
}

/** 연도별 월평균 비교 — 가장 최근 두 해 */
export function yoyStats(rows) {
  const byYear = new Map();
  for (const r of expensesOnly(rows)) {
    const y = r.date.slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, { year: y, months: new Set(), cats: new Map(), total: 0 });
    const g = byYear.get(y);
    g.months.add(r.date.slice(0, 7));
    g.total += r.amount;
    g.cats.set(r.category, (g.cats.get(r.category) || 0) + r.amount);
  }
  const years = [...byYear.values()].sort((a, b) => (a.year < b.year ? -1 : 1));
  if (years.length < 2) return null;
  const prev = years[years.length - 2];
  const now = years[years.length - 1];
  const names = new Set([...prev.cats.keys(), ...now.cats.keys()]);
  const cats = [];
  for (const name of names) {
    const p = (prev.cats.get(name) || 0) / prev.months.size;
    const n = (now.cats.get(name) || 0) / now.months.size;
    if (Math.max(p, n) < 50000) continue;
    // 금액이 작은 항목은 배율이 튀어서 비교에서 빼고, 새로 생긴 항목은 '신규'로 표시한다
    if (p < 20000 && n > 0) {
      cats.push({ name, prevMonthly: p, nowMonthly: n, growth: null, delta: n - p, isNew: true });
      continue;
    }
    cats.push({
      name,
      prevMonthly: p,
      nowMonthly: n,
      growth: p > 0 ? (n - p) / p : 1,
      delta: n - p,
      isNew: false,
    });
  }
  cats.sort((a, b) => b.delta - a.delta);
  return {
    prevYear: prev.year,
    nowYear: now.year,
    prevMonths: prev.months.size,
    nowMonths: now.months.size,
    rising: cats.filter((c) => c.delta > 0).slice(0, 3),
    falling: cats.filter((c) => c.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 2),
    prevTotalAvg: prev.total / prev.months.size,
    nowTotalAvg: now.total / now.months.size,
  };
}

export function weekdayStats(rows) {
  const sum = new Array(7).fill(0);
  const days = new Array(7).fill(0);
  const seen = [new Set(), new Set(), new Set(), new Set(), new Set(), new Set(), new Set()];
  let total = 0;
  for (const r of expensesOnly(rows)) {
    const d = new Date(r.date + 'T00:00:00');
    const w = d.getDay();
    sum[w] += r.amount;
    total += r.amount;
    const key = r.date;
    if (!seen[w].has(key)) { seen[w].add(key); days[w] += 1; }
  }
  const avg = sum.map((s, i) => (days[i] ? s / days[i] : 0));
  const weekendTotal = sum[0] + sum[6];
  return {
    sum,
    days,
    avg,
    total,
    weekendShare: total ? weekendTotal / total : 0,
    weekdayShare: total ? (total - weekendTotal) / total : 0,
    weekendAvg: (days[0] || days[6]) ? (sum[0] + sum[6]) / Math.max(1, days[0] + days[6]) : 0,
    weekdayAvg: (days[1] + days[2] + days[3] + days[4] + days[5]) ? (sum[1] + sum[2] + sum[3] + sum[4] + sum[5]) / Math.max(1, days[1] + days[2] + days[3] + days[4] + days[5]) : 0,
  };
}

export function monthPartStats(rows) {
  const parts = [
    { name: '초 (1–10일)', total: 0, count: 0 },
    { name: '중 (11–20일)', total: 0, count: 0 },
    { name: '말 (21–31일)', total: 0, count: 0 },
  ];
  let total = 0;
  for (const r of expensesOnly(rows)) {
    const d = Number(r.date.slice(8, 10));
    const i = d <= 10 ? 0 : d <= 20 ? 1 : 2;
    parts[i].total += r.amount;
    parts[i].count += 1;
    total += r.amount;
  }
  for (const p of parts) p.share = total ? p.total / total : 0;
  return { parts, total };
}

/* ---------- 반복 지출 스마트 묶기 규칙 ----------
   메모에 적힌 일반적인 상호·품목 단어만 보고 묶는다.
   특정 인물·동네·지점 이름은 규칙에 쓰지 않고, 저장된 원본 메모는 그대로 보여 준다. */
const RE_MED = /병원|약국|의원|내과|소아과|치과|이비인후과|피부과|안과|한의원|진료|처방|약값/;

const BRAND_RULES = [
  // 편의점 (이마트24도 편의점으로 먼저 잡는다)
  { label: '편의점', test: (s) => /편의점|GS\s*25|지에스\s*25|세븐일레븐|7\s*-?\s*eleven|이마트\s*24|(^|[^a-z])cu([^a-z]|$)/i.test(s) },
  { label: '반찬', test: (s) => /반찬|도시곳간/.test(s) },
  // 카페는 구체 브랜드를 먼저, 마지막에 일반 '커피'
  { label: '빽다방', test: (s) => /빽다방/.test(s) },
  { label: '스타벅스', test: (s) => /스타벅스|스벅/.test(s) },
  { label: '투썸', test: (s) => /투썸/.test(s) },
  { label: '메가커피', test: (s) => /메가\s*커피|메가엠지씨|메가\s*mgc/i.test(s) },
  { label: '컴포즈', test: (s) => /컴포즈/.test(s) },
  { label: '커피', test: (s) => /커피/.test(s) },
  // 품목은 판매처보다 먼저 (피자·치킨은 어디서 사든 한 묶음)
  { label: '피자', test: (s) => /피자/.test(s) },
  { label: '치킨', test: (s) => /치킨|통닭|교촌|bbq|bhc/i.test(s) },
  { label: '김밥', test: (s) => /김밥/.test(s) },
  { label: '빵·베이커리', test: (s) => /파리바게트|파리바게뜨|뚜레쥬르|빵/.test(s) },
  { label: '아이스크림', test: (s) => /베스킨|배스킨|아이스크림/.test(s) },
  { label: '기저귀', test: (s) => /기저귀|팸퍼스|하기스/.test(s) },
  { label: '마켓컬리', test: (s) => /마켓컬리|컬리/.test(s) },
  // 마트 이름은 '오케이마트'가 '이마트'보다 먼저 (오케이마트에 '이마트'가 들어 있음)
  { label: '오케이마트', test: (s) => /오케이\s*마트|오캐이|오케이|(^|[^a-z])ok\s*마트/i.test(s) },
  { label: '이마트', test: (s) => /이마트|트레이더스/.test(s) },
  { label: '쿠팡', test: (s) => /쿠팡/.test(s) },
  { label: '한살림', test: (s) => /한살림/.test(s) },
  {
    label: '병원·약국',
    test: (s, cat) => RE_MED.test(s)
      || (/약/.test(s) && !/계약|예약|약속/.test(s) && (cat === '건강' || /^(약|약값|약 사|약구매)$/.test(s.trim()))),
  },
  { label: '주유', test: (s) => /주유/.test(s) },
  { label: '주차', test: (s) => /주차/.test(s) },
  { label: '관리비', test: (s) => /관리비/.test(s) },
  { label: '미용·이발', test: (s) => /머리|미용실|이발|커트|펌|헤어/.test(s) },
  { label: '통신·요금', test: (s) => /핸드폰|휴대폰|통신비|요금제|인터넷\s*요금/.test(s) },
];

/** 메모 한 줄에서 브랜드·품목 뿌리를 찾는다. 없으면 null. */
export function brandRoot(memo, category) {
  const s = String(memo == null ? '' : memo);
  if (!s.trim()) return null;
  for (const rule of BRAND_RULES) {
    if (rule.test(s, category)) return rule.label;
  }
  return null;
}

/** 메모 묶음에서 가장 많이 쓴 표기 */
function topVariant(variants) {
  let memo = '';
  let best = -1;
  for (const [m, c] of variants) {
    if (c > best) { best = c; memo = m; }
  }
  return memo;
}

/**
 * 반복 지출 (3개월 이상 반복).
 * mode = 'clean'(피클 정리)이면 같은 브랜드·품목끼리 합치고,
 * children 에 원래 적힌 메모와 건수·금액을 그대로 남긴다.
 * mode = 'raw'(원본 분류)이면 예전처럼 메모별로만 센다.
 */
export function recurringStats(rows, mode = 'raw') {
  const clusters = new Map();
  for (const r of expensesOnly(rows)) {
    const k = normMemo(r.memo);
    if (k.length < 2) continue;
    if (!clusters.has(k)) {
      clusters.set(k, {
        key: k,
        variants: new Map(),
        variantTotals: new Map(),
        months: new Set(),
        count: 0,
        total: 0,
        first: r.date,
        last: r.date,
        category: r.category,
      });
    }
    const g = clusters.get(k);
    const raw = String(r.memo == null ? '' : r.memo).trim();
    g.months.add(r.date.slice(0, 7));
    g.count += 1;
    g.total += r.amount;
    g.variants.set(raw, (g.variants.get(raw) || 0) + 1);
    g.variantTotals.set(raw, (g.variantTotals.get(raw) || 0) + r.amount);
    if (r.date < g.first) g.first = r.date;
    if (r.date > g.last) {
      g.last = r.date;
      g.category = r.category;
    }
  }

  // 메모 묶음을 (피클 정리에서는 브랜드·품목 뿌리로) 다시 합친다
  const groups = new Map();
  for (const [key, c] of clusters) {
    const root = mode === 'clean' ? brandRoot(topVariant(c.variants), c.category) : null;
    const gkey = root ? 'b:' + root : 'm:' + key;
    if (!groups.has(gkey)) {
      groups.set(gkey, {
        key: gkey,
        memo: root || topVariant(c.variants),
        merged: !!root,
        memos: new Map(),
        memoTotals: new Map(),
        months: new Set(),
        count: 0,
        total: 0,
        first: c.first,
        last: c.last,
        category: c.category,
        parts: 0,
      });
    }
    const g = groups.get(gkey);
    g.parts += 1;
    g.count += c.count;
    g.total += c.total;
    for (const m of c.months) g.months.add(m);
    if (c.first < g.first) g.first = c.first;
    if (c.last > g.last) {
      g.last = c.last;
      g.category = c.category;
    }
    for (const [m, n] of c.variants) g.memos.set(m, (g.memos.get(m) || 0) + n);
    for (const [m, v] of c.variantTotals) g.memoTotals.set(m, (g.memoTotals.get(m) || 0) + v);
  }

  const out = [];
  for (const g of groups.values()) {
    if (g.months.size < 3) continue;
    const firstM = g.first.slice(0, 7);
    const lastM = g.last.slice(0, 7);
    const span = monthsBetween(firstM, lastM) + 1;
    if (span < 3) continue;
    const ratio = g.months.size / span;
    const children = [...g.memos.entries()]
      .map(([memo, count]) => ({ memo, count, total: g.memoTotals.get(memo) || 0 }))
      .sort((a, b) => b.total - a.total);
    out.push({
      key: g.key,
      memo: g.memo,
      merged: g.merged,
      parts: g.parts,
      children,
      category: g.category,
      months: g.months.size,
      span,
      count: g.count,
      total: g.total,
      monthlyAvg: g.total / span,
      last: g.last,
      ratio,
      label: ratio >= 0.7 ? '매월' : ratio >= 0.4 ? '자주' : '가끔',
    });
  }
  out.sort((a, b) => b.months - a.months || b.total - a.total);
  return out;
}

/* --- 대한민국 소비지표 ---
   all4: 국가데이터처 2026년 2분기 가계동향조사, 전국 4인 이상 가구
   preschool: 영유아·미취학 두 자녀 가정의 현실 지출 기준(앱 자체 추정) */
export const BENCHMARKS = {
  all4: {
    id: 'all4',
    label: '4인 전체 평균',
    short: '4인 가구 평균',
    source: '국가데이터처 2026년 2분기 가계동향조사',
    note: '국가데이터처 2026년 2분기 가계동향조사(전국 4인 이상 가구) 기준이에요.',
    total: 4840000,
    allHouseholds: 2939000,
    divisions: [
      { id: 'food', name: '음식·숙박', std: 756000, cats: ['식비', '카페', '술', '데이트'] },
      { id: 'grocery', name: '식료품·비주류', std: 673000, cats: ['생필품'] },
      { id: 'edu', name: '교육', std: 690000, cats: ['교육'] },
      { id: 'trans', name: '교통', std: 581000, cats: ['교통'] },
      { id: 'housing', name: '주거·수도·광열', std: 414000, cats: ['주거비', '공과금'] },
      { id: 'health', name: '보건', std: 321000, cats: ['건강'] },
      { id: 'comm', name: '정보통신', std: 272000, cats: ['통신'] },
      { id: 'other', name: '의류·문화·기타', std: 1133000, cats: null },
    ],
  },
  preschool: {
    id: 'preschool',
    label: '내 목표 기준',
    short: '내 목표 기준',
    source: '직접 고칠 수 있는 목표 기준(앱 기본값)',
    note: '항목별 목표 금액을 직접 고칠 수 있는 기준이에요. 기본값은 미취학 두 자녀 가정을 참고한 앱 제안값(월 370만 원)이고, 오른쪽 위 "기준 수정"에서 항목마다 만원 단위로 바꾸면 합계와 비율이 바로 다시 계산돼요. 고친 값은 이 기기에만 저장됩니다.',
    total: 3700000,
    divisions: [
      { id: 'food', name: '음식·숙박', std: 600000, cats: ['식비', '카페', '술', '데이트'] },
      { id: 'grocery', name: '식료품·비주류', std: 650000, cats: ['생필품'] },
      { id: 'edu', name: '교육·돌봄', std: 300000, cats: ['교육'] },
      { id: 'trans', name: '교통', std: 480000, cats: ['교통'] },
      { id: 'housing', name: '주거·수도·광열', std: 410000, cats: ['주거비', '공과금'] },
      { id: 'health', name: '보건', std: 280000, cats: ['건강'] },
      { id: 'comm', name: '정보통신', std: 200000, cats: ['통신'] },
      { id: 'other', name: '의류·문화·기타', std: 780000, cats: null },
    ],
  },
};

/** 이전 이름 호환 */
export const BENCHMARK = BENCHMARKS.all4;

/**
 * 최근 12개월 월평균을 항목별로 비교 (benchKey: 'all4' | 'preschool')
 * custom: { all4: { food: 80, ... }, preschool: {...} } — 만원 단위로 사용자가 고친 기준값
 */
export function benchmarkCompare(rows, months = 12, benchKey = 'all4', custom = null) {
  const bench = BENCHMARKS[benchKey] || BENCHMARKS.all4;
  const over = (custom && custom[benchKey]) || {};
  const divisions = bench.divisions.map((d) => {
    const v = over[d.id];
    const edited = typeof v === 'number' && isFinite(v) && v >= 0;
    return { ...d, std: edited ? Math.round(v * 10000) : d.std, defaultStd: d.std, edited };
  });
  const stdTotal = divisions.reduce((s, d) => s + d.std, 0);
  const bounds = dataBounds(rows);
  const { from, to } = periodRange(months === 12 ? 'Y1' : 'ALL', bounds);
  const range = expensesOnly(filterRange(rows, from, to));
  const span = Math.max(1, monthSpanList(from, to).length);
  const byCat = new Map();
  for (const r of range) byCat.set(r.category, (byCat.get(r.category) || 0) + r.amount);

  const rowsOut = divisions.map((d) => {
    let total = 0;
    if (d.cats) for (const c of d.cats) total += byCat.get(c) || 0;
    else for (const [c, v] of byCat) if (!divisions.some((x) => x.cats && x.cats.includes(c))) total += v;
    const ours = total / span;
    return { ...d, ours, diff: ours - d.std, rate: d.std ? ours / d.std : 0 };
  });
  const oursTotal = range.reduce((s, r) => s + r.amount, 0) / span;
  const customized = Object.keys(over).length > 0;
  return { bench, rows: rowsOut, oursTotal, span, from, to, stdTotal, divisions, customized, defaultTotal: bench.total };
}

/* ---------- 월별 남는 돈 ---------- */

/** 가계부의 달별 지출 합계 (YYYY-MM → 원) */
export function monthlySpend(rows) {
  const map = new Map();
  for (const r of expensesOnly(rows)) {
    const m = r.date.slice(0, 7);
    map.set(m, (map.get(m) || 0) + r.amount);
  }
  return map;
}

/**
 * 월별 남는 돈 — 달마다 입력한 소득(만원)과 그 달 실제 지출의 차이.
 * income: { '2026-11': 650, ... } (만원)
 * month: 보고 있는 달 (없으면 기록이 있는 가장 최근 달)
 */
export function monthlyBalance(rows, income, month) {
  const spend = monthlySpend(rows);
  const saved = income && typeof income === 'object' ? income : {};
  const entered = Object.keys(saved)
    .filter((m) => isMonth(m) && isFinite(Number(saved[m])) && Number(saved[m]) >= 0)
    .sort()
    .reverse();
  const dataMonths = [...spend.keys()].sort();
  const months = [...new Set([...dataMonths, ...entered])].sort().reverse();
  const sel = isMonth(month) && months.includes(month) ? month : (months[0] || null);
  const fallback = entered.length ? Number(saved[entered[0]]) : 600;
  const fallbackIsDefault = entered.length === 0;   /* 한 달도 소득을 넣지 않아 앱 기본값(600만 원)을 쓸 때 */
  const has = sel != null && Object.prototype.hasOwnProperty.call(saved, sel) && isFinite(Number(saved[sel])) && Number(saved[sel]) >= 0;
  const incomeMan = has ? Number(saved[sel]) : fallback;
  const spent = sel ? (spend.get(sel) || 0) : 0;
  return {
    months,
    month: sel,
    saved: has ? Number(saved[sel]) : null,
    fallback,
    fallbackIsDefault,
    incomeMan,
    spent,
    left: Math.round(incomeMan * 10000) - spent,
    entered,
  };
}
