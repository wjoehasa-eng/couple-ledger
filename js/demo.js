/* 샘플 데이터 — 화면을 미리 볼 때만 쓰는 가상의 기록.
   실제 사용자의 이름·금액·메모와는 관계없는 일반적인 값으로 만든다. */

import { addMonths } from './util.js';

function seedGen(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const SPEND = [
  { memo: '동네 마트 장보기', cat: '생필품', lo: 18000, hi: 92000, w: 5 },
  { memo: '분식집 점심', cat: '식비', lo: 8000, hi: 26000, w: 4 },
  { memo: '커피 두 잔', cat: '카페', lo: 4500, hi: 11000, w: 4 },
  { memo: '온라인 장보기', cat: '생필품', lo: 15000, hi: 68000, w: 3 },
  { memo: '버스·지하철', cat: '교통', lo: 1400, hi: 5500, w: 4 },
  { memo: '동네 병원', cat: '건강', lo: 6000, hi: 32000, w: 2 },
  { memo: '아이 옷', cat: '패션', lo: 12000, hi: 48000, w: 2 },
  { memo: '영화 관람', cat: '문화', lo: 12000, hi: 30000, w: 1 },
  { memo: '주유', cat: '교통', lo: 40000, hi: 72000, w: 2 },
  { memo: '미용실', cat: '미용', lo: 18000, hi: 45000, w: 1 },
  { memo: '편의점 간식', cat: '편의점', lo: 2500, hi: 9000, w: 3 },
  { memo: '아이 학용품', cat: '교육', lo: 6000, hi: 28000, w: 2 },
];

const FIXED = [
  { memo: '아파트 관리비', cat: '주거비', lo: 165000, hi: 205000 },
  { memo: '휴대폰 요금', cat: '통신', lo: 52000, hi: 61000 },
  { memo: '태권도 학원', cat: '교육', lo: 280000, hi: 330000 },
  { memo: '스트리밍 구독', cat: '문화', lo: 9900, hi: 17900 },
];

const SUBJECTS = ['우리', '아내', '남편', '첫째'];
const WRITERS = ['나', '배우자'];

export function buildDemoRows() {
  const rnd = seedGen(20261129);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const between = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) / 10) * 10;
  const rows = [];
  const now = new Date();
  const endMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  for (let i = 11; i >= 0; i--) {
    const month = addMonths(endMonth, -i);
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();

    for (const f of FIXED) {
      rows.push({
        date: `${month}-${String(2 + Math.floor(rnd() * 6)).padStart(2, '0')}`,
        type: '지출',
        writer: rnd() > 0.5 ? WRITERS[0] : WRITERS[1],
        subject: '우리',
        category: f.cat,
        pay: '카드',
        memo: f.memo,
        amount: between(f.lo, f.hi),
      });
    }

    const days = 12 + Math.floor(rnd() * 9);
    for (let k = 0; k < days; k++) {
      const s = pick(SPEND);
      const d = 1 + Math.floor(rnd() * lastDay);
      rows.push({
        date: `${month}-${String(d).padStart(2, '0')}`,
        type: '지출',
        writer: rnd() > 0.42 ? WRITERS[1] : WRITERS[0],
        subject: pick(SUBJECTS),
        category: s.cat,
        pay: rnd() > 0.5 ? '카드' : '현금',
        memo: s.memo,
        amount: between(s.lo, s.hi),
      });
    }
  }
  return rows;
}
