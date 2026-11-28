/* 집계 로직 (화면과 분리된 순수 함수) */

import { addMonths, monthsBetween, monthSpanList } from './util.js';

export const PERIODS = [
  { id: 'M1', label: '1개월', months: 1 },
  { id: 'M3', label: '3개월', months: 3 },
  { id: 'Y1', label: '1년', months: 12 },
  { id: 'ALL', label: '전체', months: null },
];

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

export function periodRange(period, bounds) {
  if (!bounds.max) return { from: null, to: null };
  const def = PERIODS.find((p) => p.id === period) || PERIODS[3];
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
  for (const r of rows) total += r.amount;
  const months = monthCount(rows);
  return {
    total,
    count: rows.length,
    months,
    monthlyAvg: months ? total / months : 0,
  };
}

export function splitRecurring(rows, threshold, exempt = FIXED_CATEGORIES) {
  const exemptSet = new Set(exempt);
  const regular = [];
  const oneOff = [];
  for (const r of rows) {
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
  for (const r of rows) {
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

export function categoryStats(rows, months) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.category)) {
      map.set(r.category, { name: r.category, total: 0, count: 0, memos: new Map(), monthly: new Map() });
    }
    const g = map.get(r.category);
    g.total += r.amount;
    g.count += 1;
    const mk = normMemo(r.memo) || r.memo;
    const cur = g.memos.get(mk);
    if (cur) { cur.total += r.amount; cur.count += 1; }
    else g.memos.set(mk, { memo: r.memo, total: r.amount, count: 1 });
    const m = r.date.slice(0, 7);
    g.monthly.set(m, (g.monthly.get(m) || 0) + r.amount);
  }
  const total = rows.reduce((s, r) => s + r.amount, 0) || 1;
  const out = [...map.values()].map((g) => {
    const memos = [...g.memos.values()]
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);
    const monthsList = [...g.monthly.keys()].sort();
    const trendFrom = monthsList.length > 12 ? monthsList[monthsList.length - 12] : monthsList[0];
    const span = monthsList.length ? monthSpanList(trendFrom, monthsList[monthsList.length - 1]) : [];
    const trend = span.map((m) => g.monthly.get(m) || 0);
    return {
      name: g.name,
      total: g.total,
      count: g.count,
      share: g.total / total,
      monthlyAvg: months ? g.total / months : 0,
      memos,
      trend,
    };
  });
  out.sort((a, b) => b.total - a.total);
  return out;
}

/** 연도별 월평균 비교 — 가장 최근 두 해 */
export function yoyStats(rows) {
  const byYear = new Map();
  for (const r of rows) {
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
  for (const r of rows) {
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
  for (const r of rows) {
    const d = Number(r.date.slice(8, 10));
    const i = d <= 10 ? 0 : d <= 20 ? 1 : 2;
    parts[i].total += r.amount;
    parts[i].count += 1;
    total += r.amount;
  }
  for (const p of parts) p.share = total ? p.total / total : 0;
  return { parts, total };
}

export function recurringStats(rows) {
  const map = new Map();
  for (const r of rows) {
    const k = normMemo(r.memo);
    if (k.length < 2) continue;
    if (!map.has(k)) {
      map.set(k, {
        key: k,
        memo: r.memo,
        category: r.category,
        months: new Set(),
        count: 0,
        total: 0,
        amounts: [],
        memoCounts: new Map(),
        first: r.date,
        last: r.date,
      });
    }
    const g = map.get(k);
    g.months.add(r.date.slice(0, 7));
    g.count += 1;
    g.total += r.amount;
    g.amounts.push(r.amount);
    g.memoCounts.set(r.memo, (g.memoCounts.get(r.memo) || 0) + 1);
    if (r.date < g.first) g.first = r.date;
    if (r.date > g.last) {
      g.last = r.date;
      g.category = r.category;
    }
  }
  const out = [];
  for (const g of map.values()) {
    if (g.months.size < 3) continue;
    const firstM = g.first.slice(0, 7);
    const lastM = g.last.slice(0, 7);
    const span = monthsBetween(firstM, lastM) + 1;
    if (span < 3) continue;
    const ratio = g.months.size / span;
    let memo = g.memo;
    let best = -1;
    for (const [m, c] of g.memoCounts) {
      if (c > best) { best = c; memo = m; }
    }
    out.push({
      memo,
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

/* --- 대한민국 소비지표 (국가데이터처 2026년 2분기 가계동향조사, 전국 4인 이상 가구) --- */
export const BENCHMARK = {
  source: '국가데이터처 2026년 2분기 가계동향조사',
  scope: '전국 4인 이상 가구 · 가구당 월평균',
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
};

/** 최근 12개월 월평균을 항목별로 비교 */
export function benchmarkCompare(rows, months = 12) {
  const bounds = dataBounds(rows);
  const { from, to } = periodRange(months === 12 ? 'Y1' : 'ALL', bounds);
  const range = filterRange(rows, from, to);
  const span = Math.max(1, monthSpanList(from, to).length);
  const byCat = new Map();
  for (const r of range) byCat.set(r.category, (byCat.get(r.category) || 0) + r.amount);

  const rowsOut = BENCHMARK.divisions.map((d) => {
    let total = 0;
    if (d.cats) for (const c of d.cats) total += byCat.get(c) || 0;
    else for (const [c, v] of byCat) if (!BENCHMARK.divisions.some((x) => x.cats && x.cats.includes(c))) total += v;
    const ours = total / span;
    return { ...d, ours, diff: ours - d.std, rate: d.std ? ours / d.std : 0 };
  });
  const oursTotal = range.reduce((s, r) => s + r.amount, 0) / span;
  return { rows: rowsOut, oursTotal, span, from, to, stdTotal: BENCHMARK.total };
}

/** 최근 3개월 경상 생활비 등 시뮬레이터 기초값 */
export function scenarioContext(rows, threshold) {
  const bounds = dataBounds(rows);
  const last3 = filterRange(rows, ...Object.values(periodRange('M3', bounds)));
  const split3 = splitRecurring(last3, threshold);
  const s3 = summarize(last3);
  const eduMonthly = (() => {
    const y1 = filterRange(rows, ...Object.values(periodRange('Y1', bounds)));
    const months = monthCount(y1) || 1;
    return y1.filter((r) => r.category === '교육').reduce((s, r) => s + r.amount, 0) / months;
  })();
  return {
    living3: split3.regular.reduce((s, r) => s + r.amount, 0) / Math.max(1, monthCount(last3)),
    oneOff3: split3.oneOff.reduce((s, r) => s + r.amount, 0) / Math.max(1, monthCount(last3)),
    total3: s3.monthlyAvg,
    eduMonthly,
  };
}

export function scenario(inputs, ctx) {
  const income = inputs.income * 10000;
  const fixed = inputs.fixed * 10000;
  const eduUp = inputs.eduUp * 10000;
  const reserve = inputs.reserve * 10000;
  const months = Math.max(1, inputs.months);
  const living = ctx.living3;
  const oneOff = ctx.oneOff3;
  const spend = living + fixed + eduUp;
  const surplus = income - spend;
  const monthsNeeded = surplus > 0 ? Math.ceil(reserve / surplus) : null;
  const needPerMonth = reserve / months;
  return { income, fixed, eduUp, reserve, months, living, oneOff, spend, surplus, monthsNeeded, needPerMonth, buffer: income - (living + oneOff + fixed + eduUp) };
}
