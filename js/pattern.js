/* 패턴 — 카테고리 순위, 연도별 변화, 편의 비용, 요일·월중, 반복 지출 */
import {
  dataBounds, periodRange, filterRange, summarize, categoryStats, yoyStats, weekdayStats, monthPartStats,
  recurringStats, groupSum, expensesOnly, householdGroup, variableOnly, avgScope,
} from './analytics.js';
import { KRW, won, man, pct, esc, monthLabel, monthLabelKo, colorAt, addMonths } from './util.js';
import { periodBar } from './periodbar.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

/** 반복 지출 정렬 기준 — 첫 번째(개월 많은 순)가 예전 기본 정렬이다. */
export const REC_SORTS = [
  { id: 'months', label: '개월 많은 순' },
  { id: 'monthly', label: '월 평균 큰 순' },
  { id: 'total', label: '총액 큰 순' },
  { id: 'count', label: '횟수 많은 순' },
  { id: 'recent', label: '최근 순' },
];

export function recSortId(raw) {
  return REC_SORTS.some((s) => s.id === raw) ? raw : 'months';
}

/** 반복 지출 목록을 고른 기준으로 다시 정렬한다. 같은 값이면 금액·개월 수로 한 번 더 가른다. */
export function sortRecurring(list, mode = 'months') {
  const arr = list.slice();
  const recent = (a, b) => (a.last === b.last ? 0 : (a.last < b.last ? 1 : -1));
  switch (recSortId(mode)) {
    case 'monthly': return arr.sort((a, b) => b.monthlyAvg - a.monthlyAvg || b.total - a.total);
    case 'total': return arr.sort((a, b) => b.total - a.total || b.months - a.months);
    case 'count': return arr.sort((a, b) => b.count - a.count || b.total - a.total);
    case 'recent': return arr.sort((a, b) => recent(a, b) || b.total - a.total);
    default: return arr.sort((a, b) => b.months - a.months || b.total - a.total);
  }
}

export function patternView(app) {
  const rows = app.rows;
  const bounds = dataBounds(rows);
  const { from, to } = periodRange(app.period, bounds, app.custom);
  const range = filterRange(rows, from, to);
  const s = summarize(range);
  const av = avgScope(range);
  const months = av.months || 1;
  const catMode = app.catMode === 'clean' ? 'clean' : 'raw';
  const allCats = categoryStats(range, months, { mode: catMode, from, to });
  const cats = app.catAll ? allCats : allCats.slice(0, 10);
  const yoy = yoyStats(rows);

  /* 변동비만 보기 — 고정비·비정기 지출을 빼야 주말 외식 쏠림 같은 진짜 습관이 보인다 */
  const varOnly = app.varOnly !== false;
  const habitRows = varOnly ? variableOnly(range, app.threshold) : expensesOnly(range);
  const wd = weekdayStats(habitRows);
  const mp = monthPartStats(habitRows);

  /* 편의 비용(시간 구매비) — 장보기 대신 사 먹는 비중 (월평균은 마감 달 기준) */
  const groups = groupSum(expensesOnly(range), householdGroup);
  const gTotal = (name) => (groups.find((g) => g.name === name) || { total: 0 }).total;
  const groupsAvg = groupSum(expensesOnly(av.rows), householdGroup);
  const gAvgTotal = (name) => (groupsAvg.find((g) => g.name === name) || { total: 0 }).total;
  const dining = gTotal('외식·배달·카페');
  const grocery = gTotal('장보기·생필품');
  const diningAvg = gAvgTotal('외식·배달·카페') / months;
  const groceryAvg = gAvgTotal('장보기·생필품') / months;
  const convBase = dining + grocery;
  const convAvgBase = diningAvg + groceryAvg;
  const convShare = convBase ? dining / convBase : 0;
  const fixedShare = 1 - convShare;

  /* 반복 지출 — 3개월·1년 필터는 그 기간, 1개월은 반복을 보기엔 짧아 최근 6개월로 본다 */
  const m1 = app.period === 'M1';
  const recFrom = m1 ? (addMonths(to, -5) < bounds.min ? bounds.min : addMonths(to, -5)) : from;
  const recRange = m1 ? filterRange(rows, recFrom, to) : range;
  const recSort = recSortId(app.recSort);
  const rec = sortRecurring(recurringStats(recRange, catMode), recSort);
  const maxCat = Math.max(1, cats[0] ? cats[0].total : 1);
  const maxWd = Math.max(1, ...wd.avg);
  const recShown = app.recOpen ? rec : rec.slice(0, 8);

  return `
<section class="screen">
  ${periodBar(app)}

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">카테고리 순위</h2>
      <span class="tiny muted">탭하면 자세히</span>
    </div>
    <div class="seg seg--sm" role="group" aria-label="분류 방식">
      <button type="button" class="seg__btn ${catMode === 'raw' ? 'is-active' : ''}" data-catmode="raw" aria-pressed="${catMode === 'raw'}">원본 분류</button>
      <button type="button" class="seg__btn ${catMode === 'clean' ? 'is-active' : ''}" data-catmode="clean" aria-pressed="${catMode === 'clean'}">피클 정리</button>
    </div>
    ${catMode === 'clean' ? `<p class="cat-mode-note">원본 카테고리 ${new Set(range.map((r) => r.category)).size}개를 10개 생활 그룹으로 묶었어요. 저장된 기록은 바뀌지 않아요.</p>` : ''}
    <div class="cat-list">
      ${cats.map((c, i) => {
        const open = app.openCat === c.name;
        return `
        <div class="cat-item">
          <button type="button" class="cat" data-cat="${esc(c.name)}" aria-expanded="${open}">
            <div class="cat__top">
              <span class="cat__rank">${i + 1}</span>
              <span class="cat__name">${esc(c.name)}</span>
              <span class="cat__amt">${won(c.total)}</span>
              <span class="cat__share">${pct(c.share, 1)}</span>
            </div>
            <div class="cat__bar"><span style="width:${Math.max(2, (c.total / maxCat) * 100).toFixed(1)}%;background:${colorAt(i)}"></span></div>
            <div class="cat__sub">월 ${man(c.monthlyAvg)} · ${KRW.format(c.count)}건</div>
          </button>
          ${open ? `
          <div class="cat__panel">
            <h4>많이 쓴 메모</h4>
            ${c.memos.map((m) => `<div class="mini-row"><span class="mm">${esc(m.memo)}</span><b>${won(m.total)}</b></div>`).join('') || '<div class="tiny muted">메모가 없어요</div>'}
            <div class="spark" aria-hidden="true" style="gap:${c.trendMonths > 20 ? 2 : 3}px">
              ${c.trend.map((v) => `<span title="${v ? man(v) : '0원'}" style="height:${Math.max(3, (v / Math.max(1, ...c.trend)) * 100).toFixed(1)}%"></span>`).join('')}
            </div>
            <div class="tiny muted" style="margin-top:6px">${c.trendFrom ? `${monthLabel(c.trendFrom)} – ${monthLabel(c.trendTo)} · ${c.trendMonths}개월 흐름` : '흐름 없음'}</div>
            <button type="button" class="drill-btn" data-drill="cat" data-catname="${esc(c.name)}" data-mode="${catMode}">이 내역 보기 →</button>
          </div>` : ''}
        </div>`;
      }).join('')}
    </div>
    ${allCats.length ? '' : '<p class="tiny muted">이 기간에는 기록이 없어요.</p>'}
    ${allCats.length > 10 ? `<button type="button" class="more-btn" data-act="cat-more">${app.catAll ? '접기' : `카테고리 ${allCats.length}개 모두 보기`}</button>` : ''}
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">편의 비용 <span class="card__title-sub">시간 구매비</span></h2>
      <span class="tiny muted">월 ${convBase ? man(convAvgBase) : '–'}</span>
    </div>
    <div class="result conv">
      <div class="result__label">외식·배달·카페 비중</div>
      <div class="result__big">${convBase ? pct(convShare, 0) : '–'}</div>
      <div class="result__sub">${convInsight(dining, grocery, diningAvg, groceryAvg)}</div>
    </div>
    <div class="stackbar conv__bar">
      <span class="stackbar__seg" style="width:${(fixedShare * 100).toFixed(1)}%;background:#00C2A8"></span>
      <span class="stackbar__seg" style="width:${(convShare * 100).toFixed(1)}%;background:#FF8A3D"></span>
    </div>
    <div class="split-row">
      <div>
        <span class="k"><i class="dot" style="background:#00C2A8"></i>장보기·생필품</span>
        <b>${man(grocery)}</b>
        <div class="s">월 ${man(groceryAvg)}</div>
      </div>
      <div>
        <span class="k"><i class="dot" style="background:#FF8A3D"></i>외식·배달·카페</span>
        <b>${man(dining)}</b>
        <div class="s">월 ${man(diningAvg)}</div>
      </div>
    </div>
    <p class="card__note">장보기와 외식·배달을 합친 돈 중 외식·배달이 차지하는 비중이에요. 집밥을 사 먹는 쪽으로 바꾼 '시간 구매비'라, 아이 돌보느라 바쁜 달에 이 비율이 올라가요. 피클 정리 기준으로 셉니다.</p>
  </div>

  ${yoy ? `
  <div class="card">
    <div class="card__head">
      <h2 class="card__title">연도별 변화</h2>
      <span class="tiny muted">${yoy.prevYear} → ${yoy.nowYear}</span>
    </div>
    <div class="yoy">
      ${[...yoy.rising.map((c) => ({ ...c, dir: 'up' })), ...yoy.falling.map((c) => ({ ...c, dir: 'down' }))].map((c) => {
        const max = Math.max(c.prevMonthly, c.nowMonthly, 1);
        return `
        <div class="yoy__row">
          <div class="yoy__head">
            <span class="yoy__name">${esc(c.name)}</span>
            <span class="yoy__badge ${c.dir}">${c.isNew ? '신규' : `${c.growth >= 0 ? '+' : ''}${Math.round(c.growth * 100)}%`}</span>
            <span class="yoy__vals">${c.isNew ? `올해 월 ${man(c.nowMonthly)}부터` : `월 ${man(c.prevMonthly)} → ${man(c.nowMonthly)}`}</span>
          </div>
          <div class="yoy__bars">
            <div class="yoy__bar yoy__bar--prev"><span style="width:${(c.prevMonthly / max) * 100}%"></span></div>
            <div class="yoy__bar yoy__bar--now"><span style="width:${(c.nowMonthly / max) * 100}%"></span></div>
          </div>
        </div>`;
      }).join('') || '<p class="tiny muted">비교할 만한 변화가 아직 없어요.</p>'}
    </div>
    <div class="yoy__legend">
      <span><i class="dot" style="background:#C9D6E4;display:inline-block;margin-right:5px"></i>${yoy.prevYear} 월평균</span>
      <span><i class="dot" style="background:#3182F6;display:inline-block;margin-right:5px"></i>${yoy.nowYear} 월평균</span>
    </div>
    <p class="card__note">연도별 월평균으로 비교해요.${yoy.partial ? ' 진행 중인 이번 달은 빼고 계산했어요.' : ''} ${yoy.nowYear}년은 ${yoy.nowMonths}개월치라 전체 12개월과 금액이 다를 수 있어요. 전체 지출은 월 ${man(yoy.prevTotalAvg)} → ${man(yoy.nowTotalAvg)}로 바뀌었어요.</p>
  </div>` : ''}

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">요일별 소비</h2>
      <button type="button" class="chip ${varOnly ? 'is-on' : 'chip--ghost'}" data-act="varonly-toggle" aria-pressed="${varOnly}">변동비만 보기</button>
    </div>
    <div class="wd">
      ${wd.avg.map((v, i) => `
        <div class="wd__col ${i === 0 || i === 6 ? 'is-weekend' : ''} ${v === maxWd ? 'is-max' : ''}">
          <span class="wd__bar" style="height:${Math.max(3, (v / maxWd) * 100).toFixed(1)}%"></span>
          <span class="wd__lb">${DOW[i]}</span>
        </div>`).join('')}
    </div>
    <div class="split-row">
      <div>
        <span class="k">평일 하루</span>
        <b>${man(wd.weekdayAvg)}</b>
        <div class="s">전체의 ${pct(wd.weekdayShare, 1)}</div>
      </div>
      <div>
        <span class="k">주말 하루</span>
        <b>${man(wd.weekendAvg)}</b>
        <div class="s">전체의 ${pct(wd.weekendShare, 1)}</div>
      </div>
    </div>
    <p class="card__note">${varOnly
      ? '관리비·학원비·보험료·여행 같은 고정·비정기 지출을 빼고 변동 소비만 셌어요. 기록이 있는 날만 세어 하루 평균을 냈어요.'
      : '모든 지출을 셌어요. 고정비가 섞여 있어 실제 소비 습관은 흐려질 수 있어요.'}</p>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">월중 소비</h2>
      <span class="tiny muted">${varOnly ? '변동비만' : '전체'} · 초·중·말</span>
    </div>
    <div class="stackbar stackbar--tall">
      ${mp.parts.map((p, i) => `<span class="stackbar__seg" style="width:${(p.share * 100).toFixed(1)}%;background:${['#4FB0FF', '#3182F6', '#1B64DA'][i]}"></span>`).join('')}
    </div>
    <div class="parts">
      ${mp.parts.map((p, i) => `
        <div class="part-row">
          <span class="n">${['초', '중', '말'][i]}</span>
          <span class="bar"><span style="width:${(p.share * 100).toFixed(1)}%;background:${['#4FB0FF', '#3182F6', '#1B64DA'][i]}"></span></span>
          <span class="v">${pct(p.share, 0)} · ${man(p.total)}</span>
        </div>`).join('')}
    </div>
    <p class="card__note">${mp.total ? partInsight(mp) : '이 기간에는 기록이 없어요.'}</p>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">반복 지출</h2>
      <span class="tiny muted">${catMode === 'clean' ? '브랜드·품목으로 묶음' : '3개월 이상 반복'}</span>
    </div>
    ${m1 ? `<p class="cat-mode-note">1개월만 고르면 반복을 보기엔 짧아서, 최근 6개월(${monthLabel(recFrom)}–${monthLabel(to)}) 기록으로 찾았어요.</p>` : ''}
    ${rec.length > 1 ? `
    <div class="chiprow rec__sorts" role="group" aria-label="반복 지출 정렬 기준">
      ${REC_SORTS.map((x) => `<button type="button" class="chip ${recSort === x.id ? 'is-on' : 'chip--ghost'}" data-recsort="${x.id}" aria-pressed="${recSort === x.id}">${x.label}</button>`).join('')}
    </div>` : ''}
    <div class="rec">
      ${recShown.map((r) => recRow(r, app, catMode, recSort)).join('') || '<p class="tiny muted">반복되는 지출을 찾지 못했어요.</p>'}
    </div>
    ${rec.length > 8 ? `<button type="button" class="more-btn" data-act="rec-more">${app.recOpen ? '접기' : `전체 ${rec.length}개 보기`}</button>` : ''}
    <p class="card__note">${catMode === 'clean'
      ? '같은 브랜드·품목은 하나로 합쳐서 총액을 보여 줘요. 항목을 누르면 안에 들어간 원래 메모(또는 브랜드)와 건수·금액을 그대로 볼 수 있어요. 월 금액은 처음~마지막 달 기준으로 나눈 값이에요.'
      : '같은 메모가 여러 달에 걸쳐 나온 항목을 묶었어요. 월 금액은 처음~마지막 달 기준으로 나눈 값이에요.'}</p>
  </div>
</section>`;
}

/** 반복 지출 한 줄 — 피클 정리에서는 누르면 원래 메모가 펼쳐진다 */
function recRow(r, app, catMode, recSort = 'months') {
  const body = `
    <div class="rec__main">
      <div class="rec__memo-row">
        <span class="rec__memo">${esc(r.memo)}</span>
        ${catMode === 'clean' ? `<span class="rec__fold" aria-hidden="true">${app.openRec === r.key ? '▴' : '▾'}</span>` : ''}
      </div>
      <div class="rec__meta">${esc(r.category)} · ${r.months}개월 중 ${r.count}회 · 최근 ${monthLabelKo(r.last.slice(0, 7))}</div>
    </div>
    <div class="rec__amt">
      <b>월 ${man(r.monthlyAvg)}</b>
      <span><span class="badge ${r.label === '매월' ? '' : 'badge--gray'}">${r.label}</span></span>
      <span class="rec__total ${recSort === 'total' ? 'is-strong' : ''}">총 ${man(r.total)}</span>
    </div>`;

  if (catMode !== 'clean') return `<div class="rec__row">${body}</div>`;

  const open = app.openRec === r.key;
  const many = r.children.length > 10;
  const kidTitle = r.childKind === 'brand' ? '브랜드별' : '원래 적힌 메모';
  const kidHint = r.childKind === 'brand' ? `${r.children.length}개 브랜드 · 금액 큰 순` : `${r.children.length}가지 · 금액 큰 순`;
  return `
  <div class="rec-item ${open ? 'is-open' : ''}">
    <button type="button" class="rec__row rec__row--btn" data-act="rec-item" data-reckey="${esc(r.key)}" aria-expanded="${open}">${body}</button>
    ${open ? `
    <div class="rec__panel ${many ? 'rec__panel--scroll' : ''}">
      <div class="rec__panel-head">${kidTitle} <span>${kidHint}</span></div>
      ${r.children.map((c) => `
        <div class="rec__kid">
          <span class="mm">${esc(c.memo)}</span>
          <span class="ct">${c.count}회</span>
          <b>${won(c.total)}</b>
        </div>`).join('')}
    </div>
    ${many ? '<p class="rec__more-hint">메모 칸을 위아래로 넘기면 더 볼 수 있어요</p>' : ''}` : ''}
  </div>`;
}

function convInsight(dining, grocery, diningAvg, groceryAvg) {
  if (!dining && !grocery) return '이 기간에는 장보기·외식 기록이 없어요.';
  if (dining > grocery) {
    return `사 먹는 데 월 <b>${man(diningAvg)}</b>, 장보는 데 월 <b>${man(groceryAvg)}</b>을 썼어요. 장보기보다 외식·배달이 많아요.`;
  }
  return `사 먹는 데 월 <b>${man(diningAvg)}</b>, 장보는 데 월 <b>${man(groceryAvg)}</b>을 썼어요. 장보기 중심으로 쓰고 있어요.`;
}

function partInsight(mp) {
  const [a, b, c] = mp.parts;
  const max = [a, b, c].reduce((m, p) => (p.share > m.share ? p : m), a);
  const name = max === a ? '초순' : max === b ? '중순' : '말순';
  return `${name}에 가장 많이 써요. 전체의 ${pct(max.share, 0)}예요.`;
}
