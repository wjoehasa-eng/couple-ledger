/* 홈 — 이번 달 페이스, 3층 생활비 구성, 주체 비중, 월별 추이 */
import { dataBounds, periodRange, filterRange, summarize, groupSum, monthlySeries, expensesOnly, layerStats, openMonth, benchTotal, avgScope, spendingLayer, isBenchExcluded, closedBounds } from './analytics.js';
import { KRW, won, man, pct, esc, colorAt, monthLabel, monthLabelKo, addMonths } from './util.js';
import { periodBar } from './periodbar.js';

const LAYERS = [
  { key: 'fixed', name: '고정비', desc: '주거, 보험·통신, 교육·돌봄', color: '#3182F6' },
  { key: 'variable', name: '통제가능 변동비', desc: '장보기, 외식·배달, 의류·의료·교통', color: '#00C2A8' },
  { key: 'irregular', name: '비정기·특별비', desc: '여행, 가전·경조사, 큰 한 번 지출', color: '#FF8A3D' },
];

/** '415만' → '415만 원', '5,000원'은 그대로 */
function manWon(n) {
  const t = man(n);
  return t.endsWith('원') ? t : t + ' 원';
}

export function homeView(app) {
  const rows = app.rows;
  const bounds = dataBounds(rows);
  const { from, to } = periodRange(app.period, bounds, app.custom);
  const range = filterRange(rows, from, to);
  const s = summarize(range);
  const av = avgScope(range);
  const months = av.months || 1;

  const lay = layerStats(range, app.threshold);
  const layAvg = layerStats(av.rows, app.threshold);
  const layTotal = lay.total || 1;

  const subjects = groupSum(expensesOnly(range), (r) => r.subject);
  const subAvgMap = new Map(groupSum(expensesOnly(av.rows), (r) => r.subject).map((g) => [g.name, g.total]));
  const kidRows = expensesOnly(range).filter((r) => /아들|아기|첫째|둘째/.test(String(r.subject || '')));
  const kidTotal = kidRows.reduce((a, r) => a + r.amount, 0);

  // 차트는 고른 기간의 달들을 보여 준다 (전체면 전부, 1년·3개월·1개월은 최근 12개월까지)
  const seriesFrom = app.period === 'ALL' ? bounds.min
    : app.period === 'CUSTOM' ? from
      : (addMonths(to, -11) < bounds.min ? bounds.min : addMonths(to, -11));
  const series = monthlySeries(rows, seriesFrom, to);
  const maxTotal = Math.max(1, ...series.map((m) => m.total));
  const selMonth = series.some((m) => m.month === app.chartMonth) ? app.chartMonth : to;
  const sel = series.find((m) => m.month === selMonth) || series[series.length - 1];

  const topOneOff = lay.irregularRows
    .filter((r) => r.amount >= app.threshold)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  const pace = runRate(app, from, to);
  const cutScope = months <= 1 && to === openMonth() ? '이번 달' : '이 기간';

  return `
<section class="screen">
  ${periodBar(app)}

  <div class="card hero">
    <div class="hero__label">총 지출</div>
    <div class="hero__amount">${KRW.format(s.total)}<span>원</span></div>
    <div class="hero__meta">
      <div><span class="k">월평균</span><b>${won(s.monthlyAvg)}</b></div>
      <div><span class="k">거래</span><b>${KRW.format(s.count)}건</b></div>
    </div>
    ${s.partial ? '<p class="hero__note">월평균은 아직 진행 중인 이번 달을 빼고 마감된 달로 계산했어요.</p>' : ''}
    ${pace}
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">생활비 구성</h2>
      <button type="button" class="chip ${app.thrOpen ? 'is-on' : ''}" data-act="thr-toggle">특별비 기준 ${man(app.threshold)}↑</button>
    </div>
    <div class="stackbar stackbar--tall">
      ${LAYERS.map((L) => `<span class="stackbar__seg" style="width:${((lay[L.key] / layTotal) * 100).toFixed(1)}%;background:${L.color}"></span>`).join('')}
    </div>
    <div class="layer-list">
      ${LAYERS.map((L) => `
        <div class="layer-row">
          <i class="dot" style="background:${L.color}"></i>
          <div class="layer-row__main">
            <div class="layer-row__name">${L.name}<span>${pct(lay[L.key] / layTotal, 0)}</span></div>
            <div class="layer-row__sub">${L.desc}</div>
          </div>
          <div class="layer-row__amt"><b>${won(lay[L.key])}</b><span>월 ${man(layAvg[L.key] / months)}</span></div>
        </div>`).join('')}
    </div>
    <div class="layer-insight">
      <span>${cutScope} 내가 실제로 줄일 수 있는 돈</span>
      <b>${won(lay.variable)}</b>
      <i>전체의 ${pct(lay.variable / layTotal, 0)}</i>
    </div>
    <div class="thr-panel" ${app.thrOpen ? '' : 'hidden'}>
      <div class="thr-panel__value">
        <b>${won(app.threshold)} 이상</b>
        <span>비정기·특별비로 봅니다</span>
      </div>
      <input type="range" min="100000" max="2000000" step="50000" value="${app.threshold}" data-act="threshold" aria-label="비정기 큰 지출 기준 금액">
      <div class="thr-panel__scale"><span>10만</span><span>50만</span><span>100만</span><span>200만</span></div>
      ${topOneOff.length ? `
        <div class="divider"></div>
        <h4 class="tiny muted" style="margin:2px 0 6px;font-weight:700">큰 지출 내역</h4>
        ${topOneOff.map((r) => `<div class="mini-row"><span class="mm">${esc(r.memo || r.category)}</span><b>${won(r.amount)}</b></div>`).join('')}
      ` : ''}
      <p class="tiny muted" style="margin:10px 0 0;line-height:1.5">주거·보험·통신·교육은 금액이 커도 매달 나가는 고정비라 그대로 두고, 기준 금액을 넘는 한 번 지출만 비정기로 뺐어요.</p>
    </div>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">주체별 비중</h2>
      <span class="tiny muted">${subjects.length}개</span>
    </div>
    ${kidTotal ? `
    <div class="kid-badge">
      <span>아이 지출 합계 (아들 + 아기)</span>
      <b>${won(kidTotal)}</b>
      <i>${pct(kidTotal / (s.total || 1), 0)}</i>
    </div>` : ''}
    <div class="stackbar">
      ${subjects.map((g, i) => `<span class="stackbar__seg" style="width:${(s.total ? (g.total / s.total) * 100 : 0).toFixed(1)}%;background:${colorAt(i)}"></span>`).join('')}
    </div>
    <div class="legend">
      ${subjects.map((g, i) => `
        <div class="legend__row">
          <i class="dot" style="background:${colorAt(i)}"></i>
          <div>
            <div class="legend__name">${esc(g.name)}</div>
            <div class="legend__sub">${KRW.format(g.count)}건 · 월 ${man((subAvgMap.get(g.name) || 0) / months)}</div>
          </div>
          <div class="legend__amt"><b>${won(g.total)}</b><span>${pct(s.total ? g.total / s.total : 0, 1)}</span></div>
        </div>`).join('')}
    </div>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">월별 추이</h2>
      <span class="tiny muted">막대를 눌러 보세요</span>
    </div>
    <div class="chart">
      <div class="chart__scroll">
        <div class="bars">
          ${series.map((m) => `
            <button type="button" class="bar ${m.month === selMonth ? 'is-sel' : ''}" data-month="${m.month}" aria-label="${monthLabelKo(m.month)} ${won(m.total)}">
              <span class="bar__fill" style="height:${Math.max(2, (m.total / maxTotal) * 100).toFixed(1)}%"></span>
              <span class="bar__label">${monthLabel(m.month)}</span>
            </button>`).join('')}
        </div>
      </div>
      <div class="chart__detail">
        <div>
          <div class="m">${monthLabelKo(selMonth)}</div>
          <b>${won(sel.total)}</b>
        </div>
        <div class="right">
          ${sel.top ? `최다 ${esc(sel.top.name)}<br><b style="font-size:12.5px;color:#191F28">${won(sel.top.total)}</b>` : '기록 없음'}
        </div>
      </div>
      ${sel && sel.count ? `<button type="button" class="drill-btn" data-drill="month" data-month="${selMonth}">${monthLabelKo(selMonth)} 내역 보기 →</button>` : ''}
    </div>
  </div>
</section>`;
}

/**
 * 이번 달 경상 지출 페이스 — 목표(내 목표 기준)와 기준을 맞추기 위해 보험·비정기 지출을 빼고,
 * 월초에 고정비가 몰려도 과도하게 튀지 않도록 고정비(실적·최근 평균 중 큰 값) + 변동비 일할 추산으로 계산한다.
 */
function runRate(app, from, to) {
  const cur = openMonth();
  if (!from || !to || cur < from || cur > to) return '';
  const curRows = expensesOnly(app.rows).filter((r) => r.date.slice(0, 7) === cur);
  if (!curRows.length) return '';

  let fixedSpent = 0;
  let varSpent = 0;
  let excludedSpent = 0;
  for (const r of curRows) {
    if (isBenchExcluded(r)) { excludedSpent += r.amount; continue; }
    const layer = spendingLayer(r, app.threshold);
    if (layer === 'irregular') { excludedSpent += r.amount; continue; }
    if (layer === 'fixed') fixedSpent += r.amount;
    else varSpent += r.amount;
  }
  const regularSpent = fixedSpent + varSpent;
  if (!regularSpent && !excludedSpent) return '';

  /* 최근 마감 3개월의 평균 고정비(보험 제외)로 월초 미청구 고정비까지 보수적으로 반영 */
  const cb = closedBounds(app.rows);
  let recentFixedAvg = 0;
  if (cb.max && cb.max < cur) {
    const fFrom = addMonths(cb.max, -2) < cb.min ? cb.min : addMonths(cb.max, -2);
    const closedRecent = expensesOnly(filterRange(app.rows, fFrom, cb.max)).filter((r) => !isBenchExcluded(r));
    const closedMonthCnt = new Set(closedRecent.map((r) => r.date.slice(0, 7))).size;
    if (closedMonthCnt) {
      const fSum = closedRecent.reduce((s, r) => (spendingLayer(r, app.threshold) === 'fixed' ? s + r.amount : s), 0);
      recentFixedAvg = fSum / closedMonthCnt;
    }
  }

  const now = new Date();
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const elapsed = Math.max(1, now.getDate());
  const dayPct = Math.min(1, elapsed / days);
  const target = benchTotal('preschool', app.benchCustom);
  const burnPct = target ? regularSpent / target : 0;
  const projectedFixed = Math.max(fixedSpent, recentFixedAvg);
  const projectedVar = (varSpent * days) / elapsed;
  const projected = Math.round(projectedFixed + projectedVar);
  const ahead = target ? projected > target : false;
  const label = ahead ? '목표 초과 예상' : '목표 범위 안에 있어요';

  return `
    <div class="pace">
      <div class="pace__head">
        <b>이번 달 경상 지출 페이스</b>
        <span class="pace__tag ${ahead ? 'is-over' : 'is-ok'}">${label}</span>
      </div>
      <div class="pace__bar" role="img" aria-label="이달 ${pct(dayPct, 0)} 지났고 경상 목표의 ${pct(burnPct, 0)}를 썼어요">
        <span class="pace__fill ${ahead ? 'is-over' : ''}" style="width:${(Math.min(1, burnPct) * 100).toFixed(1)}%"></span>
        <span class="pace__mark" style="left:${(dayPct * 100).toFixed(1)}%"></span>
      </div>
      <div class="pace__scale">
        <span>날짜 ${pct(dayPct, 0)}</span>
        <span>경상 목표 소진 ${pct(burnPct, 0)}</span>
      </div>
      <p class="pace__text">이달 ${pct(dayPct, 0)} 지났고 경상 생활비 <b>${manWon(regularSpent)}</b>을 썼어요. <b>예상 월말 ${manWon(projected)}</b> <span>(목표 ${manWon(target)}${excludedSpent ? ` · 보험·비정기 ${manWon(excludedSpent)} 제외` : ''})</span></p>
    </div>`;
}
