/* 홈 — 기간 요약, 생활비 구성, 주체/입력자 비중, 월별 추이 */
import { PERIODS, dataBounds, periodRange, filterRange, summarize, splitRecurring, groupSum, monthlySeries, monthCount } from './analytics.js';
import { KRW, won, man, pct, esc, colorAt, monthLabel, monthLabelKo, addMonths } from './util.js';

export function homeView(app) {
  const rows = app.rows;
  const bounds = dataBounds(rows);
  const { from, to } = periodRange(app.period, bounds);
  const range = filterRange(rows, from, to);
  const s = summarize(range);
  const split = splitRecurring(range, app.threshold);
  const regTotal = split.regular.reduce((a, r) => a + r.amount, 0);
  const offTotal = split.oneOff.reduce((a, r) => a + r.amount, 0);
  const months = s.months || 1;
  const regShare = s.total ? regTotal / s.total : 0;
  const offShare = s.total ? offTotal / s.total : 0;

  const subjects = groupSum(range, (r) => r.subject);
  const writers = groupSum(range, (r) => r.writer);

  // 차트는 최근 12개월(전체 기간이면 전부)을 보여 준다
  const seriesFrom = app.period === 'ALL' ? bounds.min : (addMonths(to, -11) < bounds.min ? bounds.min : addMonths(to, -11));
  const series = monthlySeries(rows, seriesFrom, to);
  const maxTotal = Math.max(1, ...series.map((m) => m.total));
  const selMonth = series.some((m) => m.month === app.chartMonth) ? app.chartMonth : to;
  const sel = series.find((m) => m.month === selMonth) || series[series.length - 1];

  const topOneOff = split.oneOff.slice().sort((a, b) => b.amount - a.amount).slice(0, 5);

  return `
<section class="screen">
  <div class="periodbar">
    <div class="seg" role="tablist" aria-label="조회 기간">
      ${PERIODS.map((p) => `<button type="button" class="seg__btn ${app.period === p.id ? 'is-active' : ''}" data-period="${p.id}" role="tab" aria-selected="${app.period === p.id}">${p.label}</button>`).join('')}
    </div>
    <p class="periodbar__meta">${from ? `${monthLabel(from)} – ${monthLabel(to)} · ${months}개월` : '기록 없음'}</p>
  </div>

  <div class="card hero">
    <div class="hero__label">총 지출</div>
    <div class="hero__amount">${KRW.format(s.total)}<span>원</span></div>
    <div class="hero__meta">
      <div><span class="k">월평균</span><b>${won(s.monthlyAvg)}</b></div>
      <div><span class="k">거래</span><b>${KRW.format(s.count)}건</b></div>
    </div>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">생활비 구성</h2>
      <button type="button" class="chip ${app.thrOpen ? 'is-on' : ''}" data-act="thr-toggle">큰 지출 ${man(app.threshold)}↑</button>
    </div>
    <div class="stackbar stackbar--tall">
      <span class="stackbar__seg" style="width:${(regShare * 100).toFixed(1)}%;background:#3182F6"></span>
      <span class="stackbar__seg" style="width:${(offShare * 100).toFixed(1)}%;background:#FF8A3D"></span>
    </div>
    <div class="split-row">
      <div>
        <span class="k"><i class="dot" style="background:#3182F6"></i>경상 생활비</span>
        <b>${won(regTotal)}</b>
        <div class="s">월 ${man(regTotal / months)} · ${KRW.format(split.regular.length)}건</div>
      </div>
      <div>
        <span class="k"><i class="dot" style="background:#FF8A3D"></i>일회성 큰 지출</span>
        <b>${won(offTotal)}</b>
        <div class="s">월 ${man(offTotal / months)} · ${KRW.format(split.oneOff.length)}건</div>
      </div>
    </div>
    <div class="thr-panel" ${app.thrOpen ? '' : 'hidden'}>
      <div class="thr-panel__value">
        <b>${won(app.threshold)} 이상</b>
        <span>일회성으로 봅니다</span>
      </div>
      <input type="range" min="100000" max="2000000" step="50000" value="${app.threshold}" data-act="threshold" aria-label="일회성 큰 지출 기준 금액">
      <div class="thr-panel__scale"><span>10만</span><span>50만</span><span>100만</span><span>200만</span></div>
      ${topOneOff.length ? `
        <div class="divider"></div>
        <h4 class="tiny muted" style="margin:2px 0 6px;font-weight:700">큰 지출 내역</h4>
        ${topOneOff.map((r) => `<div class="mini-row"><span class="mm">${esc(r.memo || r.category)}</span><b>${won(r.amount)}</b></div>`).join('')}
      ` : ''}
      <p class="tiny muted" style="margin:10px 0 0;line-height:1.5">주거비·공과금·통신·보험은 금액이 커도 매달 나가는 고정비라 경상에 넣었어요.</p>
    </div>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">주체별 비중</h2>
      <span class="tiny muted">${subjects.length}개</span>
    </div>
    <div class="stackbar">
      ${subjects.map((g, i) => `<span class="stackbar__seg" style="width:${(s.total ? (g.total / s.total) * 100 : 0).toFixed(1)}%;background:${colorAt(i)}"></span>`).join('')}
    </div>
    <div class="legend">
      ${subjects.map((g, i) => `
        <div class="legend__row">
          <i class="dot" style="background:${colorAt(i)}"></i>
          <div>
            <div class="legend__name">${esc(g.name)}</div>
            <div class="legend__sub">${KRW.format(g.count)}건 · 월 ${man(g.total / months)}</div>
          </div>
          <div class="legend__amt"><b>${won(g.total)}</b><span>${pct(s.total ? g.total / s.total : 0, 1)}</span></div>
        </div>`).join('')}
    </div>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">입력자별 비중</h2>
      <span class="tiny muted">누가 기록했나</span>
    </div>
    <div class="legend">
      ${writers.map((g, i) => `
        <div class="legend__row">
          <div class="tx__icon" style="background:${colorAt(i + 3)}1F;color:${colorAt(i + 3)}">${esc((g.name || '?').slice(0, 1))}</div>
          <div style="flex:1;min-width:0">
            <div class="legend__name">${esc(g.name || '미지정')}</div>
            <div class="cat__bar" style="margin:7px 0 0"><span style="width:${(s.total ? (g.total / s.total) * 100 : 0).toFixed(1)}%;background:${colorAt(i + 3)}"></span></div>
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
    </div>
  </div>
</section>`;
}
