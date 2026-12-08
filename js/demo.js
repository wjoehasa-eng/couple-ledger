/* 샘플 데이터 — 화면을 미리 볼 때만 쓰는 가상의 기록.
   실제 사용자의 이름·금액·메모와는 관계없는 일반적인 값으로 만든다.
   실제 가계부의 기록 습관(장보기는 생필품, 외식은 식비·카페, 보험은 건강, 구독은 기타,
   주체는 우리·남편·아내·아들·아기)을 닮게 만들어 새 분류·토글이 그대로 시험되게 한다. */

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
  { memo: '한살림 장보기', cat: '생필품', lo: 25000, hi: 70000, w: 2 },
  { memo: '삼겹살', cat: '생필품', lo: 12000, hi: 28000, w: 2 },
  { memo: '반찬', cat: '생필품', lo: 6000, hi: 18000, w: 2 },
  { memo: '분식집 점심', cat: '식비', lo: 8000, hi: 26000, w: 4 },
  { memo: '배민 치킨', cat: '식비', lo: 18000, hi: 32000, w: 2 },
  { memo: '스타벅스', cat: '카페', lo: 4500, hi: 12000, w: 3 },
  { memo: '메가커피', cat: '카페', lo: 2500, hi: 6000, w: 3 },
  { memo: '온라인 장보기', cat: '생필품', lo: 15000, hi: 68000, w: 3 },
  { memo: '버스·지하철', cat: '교통', lo: 1400, hi: 5500, w: 4 },
  { memo: '동네 병원', cat: '건강', lo: 6000, hi: 32000, w: 2 },
  { memo: '소아과', cat: '건강', lo: 5000, hi: 12000, w: 2 },
  { memo: '아이 옷', cat: '패션', lo: 12000, hi: 48000, w: 2 },
  { memo: '영화 관람', cat: '문화', lo: 12000, hi: 30000, w: 1 },
  { memo: '주유', cat: '교통', lo: 40000, hi: 72000, w: 2 },
  { memo: '미용실', cat: '미용', lo: 18000, hi: 45000, w: 1 },
  { memo: '편의점 간식', cat: '편의점', lo: 2500, hi: 9000, w: 3 },
  { memo: '유치원 특활비', cat: '교육', lo: 40000, hi: 80000, w: 1 },
];

const FIXED = [
  { memo: '아파트 관리비', cat: '주거비', lo: 165000, hi: 205000 },
  { memo: '휴대폰 요금', cat: '통신', lo: 52000, hi: 61000 },
  { memo: '태권도 학원', cat: '교육', lo: 280000, hi: 330000 },
  { memo: '스트리밍 구독', cat: '문화', lo: 9900, hi: 17900 },
  { memo: '현대해상 보험료', cat: '건강', lo: 110000, hi: 130000 },
  { memo: '제미나이 구독', cat: '기타', lo: 26000, hi: 31000 },
];

/* 1년에 몇 번만 나가는 비정기 지출 — 비정기·특별비 층을 시험한다 */
const RARE = [
  { memo: '겨울 타이어', cat: '교통', amount: 480000 },
  { memo: '[제주] 숙소', cat: '여행', amount: 320000 },
  { memo: '청소기', cat: '기타', amount: 350000 },
  { memo: '경조사 축의금', cat: '기타', amount: 100000 },
];

const SUBJECTS = ['우리', '남편', '아내', '아들', '아기'];
const WRITERS = ['나', '배우자'];

export function buildDemoRows() {
  const rnd = seedGen(20261208);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const between = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) / 10) * 10;
  const kid = () => (rnd() > 0.45 ? '아들' : '아기');
  const rows = [];
  const now = new Date();
  const endMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  for (let i = 11; i >= 0; i--) {
    const month = addMonths(endMonth, -i);
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    /* 이번 달은 오늘까지만 — 진행 중인 달의 지출 페이스를 실제처럼 보이게 */
    const maxDay = month === endMonth ? Math.min(lastDay, now.getDate()) : lastDay;

    for (const f of FIXED) {
      rows.push({
        date: `${month}-${String(Math.min(maxDay, 2 + Math.floor(rnd() * 6))).padStart(2, '0')}`,
        type: '지출',
        writer: rnd() > 0.5 ? WRITERS[0] : WRITERS[1],
        subject: f.cat === '교육' ? kid() : '우리',
        category: f.cat,
        pay: '카드',
        memo: f.memo,
        amount: between(f.lo, f.hi),
      });
    }

    const days = Math.max(4, Math.round((14 + Math.floor(rnd() * 8)) * (maxDay / lastDay)));
    for (let k = 0; k < days; k++) {
      const s = pick(SPEND);
      const d = 1 + Math.floor(rnd() * maxDay);
      const kidish = s.cat === '교육' || s.memo === '소아과';
      rows.push({
        date: `${month}-${String(d).padStart(2, '0')}`,
        type: '지출',
        writer: rnd() > 0.42 ? WRITERS[1] : WRITERS[0],
        subject: kidish ? kid() : (rnd() > 0.55 ? pick(SUBJECTS.slice(0, 3)) : '우리'),
        category: s.cat,
        pay: rnd() > 0.5 ? '카드' : '현금',
        memo: s.memo,
        amount: between(s.lo, s.hi),
      });
    }

    /* 1년에 두 번(4월·9월)쯤 큰 지출 */
    if (m === 4 || m === 9) {
      for (const r of RARE) {
        rows.push({
          date: `${month}-${String(Math.min(maxDay, 12 + Math.floor(rnd() * 10))).padStart(2, '0')}`,
          type: '지출',
          writer: WRITERS[0],
          subject: '우리',
          category: r.cat,
          pay: '카드',
          memo: r.memo,
          amount: r.amount,
        });
      }
    }
  }
  return rows;
}
