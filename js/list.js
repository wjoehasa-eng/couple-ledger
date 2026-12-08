/* 내역 — 검색·기간·필터·정렬 + 데이터 관리 */
import { PERIODS, dataBounds, periodRange, filterRange, summarize, isMonth, expensesOnly, groupSum, householdGroup, HOUSEHOLD_GROUPS } from './analytics.js';
import { won, man, pct, esc, dateLabel, dowLabel, colorAt, monthLabel, monthLabelKo, monthSpanList } from './util.js';

function optionList(values, selected, allLabel) {
  return `<option value="">${allLabel}</option>` + values.map((v) =>
    `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(v)}</option>`).join('');
}

/** 내역 기간 칩이 켜져 있을 때(월별 선택이 비어 있을 때)의 범위. 없으면 from/to = null */
export function listPeriodRange(app) {
  const f = app.list;
  if (!f.period || f.month) return { from: null, to: null };
  const bounds = dataBounds(app.rows);
  if (!bounds.max) return { from: null, to: null };
  return periodRange(f.period, bounds, f.custom);
}

export function filterRows(app) {
  const f = app.list;
  const q = (f.q || '').trim().toLowerCase();
  const span = listPeriodRange(app);
  let rows = app.rows.filter((r) => {
    const m = r.date.slice(0, 7);
    // 기간 칩이 켜져 있으면 그 범위만, 월별 선택이 있으면 그 달만 본다
    if (span.from && span.to && (m < span.from || m > span.to)) return false;
    if (f.month && m !== f.month) return false;
    if (f.subject && r.subject !== f.subject) return false;
    if (f.writer && r.writer !== f.writer) return false;
    if (f.category && r.category !== f.category) return false;
    if (f.group && householdGroup(r) !== f.group) return false;
    if (q) {
      const hay = (r.memo + ' ' + r.category + ' ' + r.subject + ' ' + r.writer).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if (f.sort === 'amount') rows = rows.slice().sort((a, b) => b.amount - a.amount || (a.date < b.date ? 1 : -1));
  else rows = rows.slice().sort((a, b) => (a.date === b.date ? b.amount - a.amount : (a.date < b.date ? 1 : -1)));
  return rows;
}

export function listBody(app) {
  const rows = filterRows(app);
  const shown = rows.slice(0, app.list.limit);
  /* 합계는 지출만 — 입금(수입) 행은 따로 더해 따로 보여 준다 */
  const sum = rows.reduce((s, r) => (r.type === '수입' ? s : s + r.amount), 0);
  const inSum = rows.reduce((s, r) => (r.type === '수입' ? s + r.amount : s), 0);

  let html = `
  <div class="list-head">
    <b>${rows.length.toLocaleString('ko-KR')}건</b>
    <span>지출 합계 ${won(sum)}${inSum ? ` · 입금 ${won(inSum)}` : ''}</span>
  </div>`;

  if (!rows.length) {
    html += `<div class="empty-list">조건에 맞는 내역이 없어요.<br>검색어나 필터를 바꿔 보세요.</div>`;
    return html;
  }

  if (app.list.sort === 'date') {
    const groups = new Map();
    for (const r of shown) {
      if (!groups.has(r.date)) groups.set(r.date, []);
      groups.get(r.date).push(r);
    }
    html += [...groups.entries()].map(([date, items]) => {
      const daySum = items.reduce((s, r) => (r.type === '수입' ? s : s + r.amount), 0);
      const dayIn = items.reduce((s, r) => (r.type === '수입' ? s + r.amount : s), 0);
      const dayParts = [];
      if (daySum || !dayIn) dayParts.push(won(daySum));
      if (dayIn) dayParts.push(`입금 ${won(dayIn)}`);
      return `
      <div class="tx-group">
        <div class="tx-day"><b>${dateLabel(date)} ${dowLabel(date)}</b><span>${dayParts.join(' · ')}</span></div>
        ${items.map(txRow).join('')}
      </div>`;
    }).join('<div style="height:10px"></div>');
  } else {
    html += `<div class="tx-group">${shown.map(txRow).join('')}</div>`;
  }

  if (rows.length > shown.length) {
    html += `<button type="button" class="more-btn" data-act="list-more">더 보기 (${(rows.length - shown.length).toLocaleString('ko-KR')}건 남음)</button>`;
  }
  return html;
}

function catColor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return colorAt(h % 7);
}

function txRow(r) {
  const isIncome = r.type === '수입';
  const c = catColor(r.category);
  return `
  <div class="tx">
    <div class="tx__icon" style="background:${c}1A;color:${c}">${esc(r.category.slice(0, 1))}</div>
    <div class="tx__main">
      <div class="tx__memo">${esc(r.memo)}</div>
      <div class="tx__meta">${r.secret
        ? `${esc(r.category)} · <span class="tx__secret">잠금 항목</span>`
        : `${esc(r.category)} · ${esc(r.subject)} · ${esc(r.writer || '미지정')}`}</div>
    </div>
    <div class="tx__amt ${isIncome ? 'tx__amt--in' : ''}">${isIncome ? '+' : ''}${won(r.amount)}</div>
  </div>`;
}

export function hasListFilter(f) {
  return !!(f.q || f.month || f.subject || f.writer || f.category || f.group || (f.period && f.period !== 'ALL'));
}

export function writerCardBody(app) {
  const shownRows = filterRows(app);
  const writerStats = groupSum(expensesOnly(shownRows), (r) => r.writer);
  const writerTotal = writerStats.reduce((s, g) => s + g.total, 0);
  if (!writerStats.length) return '<p class="tiny muted">이 조건에는 입력자가 적힌 지출이 없어요.</p>';
  return `<div class="legend">
      ${writerStats.map((g, i) => `
        <div class="legend__row">
          <div class="tx__icon" style="background:${colorAt(i + 3)}1F;color:${colorAt(i + 3)}">${esc((g.name || '?').slice(0, 1))}</div>
          <div style="flex:1;min-width:0">
            <div class="legend__name">${esc(g.name || '미지정')}</div>
            <div class="cat__bar" style="margin:7px 0 0"><span style="width:${(writerTotal ? (g.total / writerTotal) * 100 : 0).toFixed(1)}%;background:${colorAt(i + 3)}"></span></div>
          </div>
          <div class="legend__amt"><b>${won(g.total)}</b><span>${pct(writerTotal ? g.total / writerTotal : 0, 1)}</span></div>
        </div>`).join('')}
    </div>`;
}

export function listView(app) {
  const months = [...new Set(app.rows.map((r) => r.date.slice(0, 7)))].sort().reverse();
  const cats = [...new Set(app.rows.map((r) => r.category))].sort((a, b) => a.localeCompare(b, 'ko'));
  const subjects = [...new Set(app.rows.map((r) => r.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const writers = [...new Set(app.rows.map((r) => r.writer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const f = app.list;
  const period = f.month ? '' : (f.period || '');
  const span = listPeriodRange(app);
  const bounds = dataBounds(app.rows);
  const total = app.rows.length;
  const lastExport = app.meta.lastExportAt ? new Date(app.meta.lastExportAt) : null;
  const isDemo = !!app.meta.demo;

  return `
<section class="screen">
  <div class="filters">
    <div class="seg seg--five" role="tablist" aria-label="내역 기간">
      ${PERIODS.map((p) => `<button type="button" class="seg__btn ${period === p.id ? 'is-active' : ''}" data-listperiod="${p.id}" role="tab" aria-selected="${period === p.id}">${p.label}</button>`).join('')}
    </div>
    ${period === 'CUSTOM' ? listRangePicker(bounds, span) : ''}
    ${span.from && span.to ? `<p class="filters__meta">${monthLabel(span.from)} – ${monthLabel(span.to)} · ${summarize(filterRange(app.rows, span.from, span.to)).months}개월</p>` : ''}
    <div class="search">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      <input type="search" placeholder="메모·카테고리·주체 검색" value="${esc(f.q)}" data-search aria-label="내역 검색">
    </div>
    <div class="chiprow">
      <select class="select-chip ${f.month ? 'is-on' : ''}" data-filter="month" aria-label="월 필터">${optionList(months, f.month, '전체 월')}</select>
      <select class="select-chip ${f.subject ? 'is-on' : ''}" data-filter="subject" aria-label="주체 필터">${optionList(subjects, f.subject, '주체 전체')}</select>
      <select class="select-chip ${f.writer ? 'is-on' : ''}" data-filter="writer" aria-label="입력자 필터">${optionList(writers, f.writer, '입력자 전체')}</select>
      <select class="select-chip ${f.category ? 'is-on' : ''}" data-filter="category" aria-label="카테고리 필터">${optionList(cats, f.category, '카테고리 전체')}</select>
      <select class="select-chip ${f.group ? 'is-on' : ''}" data-filter="group" aria-label="생활 그룹 필터">${optionList(HOUSEHOLD_GROUPS, f.group, '생활 그룹 전체')}</select>
    </div>
    <div class="chiprow">
      <button type="button" class="chip ${f.sort === 'date' ? 'is-on' : 'chip--ghost'}" data-sort="date">최신순</button>
      <button type="button" class="chip ${f.sort === 'amount' ? 'is-on' : 'chip--ghost'}" data-sort="amount">금액 큰 순</button>
      <button type="button" class="chip chip--ghost" id="btnFilterReset" data-act="filter-reset"${hasListFilter(f) ? '' : ' hidden'}>필터 초기화</button>
    </div>
  </div>

  <div id="listBody">${listBody(app)}</div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">입력자별 비중</h2>
      <span class="tiny muted">누가 기록했나</span>
    </div>
    <div id="writerCardBody">${writerCardBody(app)}</div>
    <p class="card__note">위에서 고른 조건(검색·기간·필터)에 맞는 지출만 세요.</p>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">데이터 관리</h2>
      <span class="tiny muted">${isDemo ? '샘플 데이터' : '내 기록'}</span>
    </div>
    <div class="data-actions">
      <button type="button" class="act" data-action="import-csv"><b>CSV 불러오기</b><span>여러 개 한 번에</span></button>
      <button type="button" class="act" data-action="import-json"><b>백업 복원</b><span>JSON 파일</span></button>
      <button type="button" class="act" data-action="export-json"><b>백업 내보내기</b><span>JSON으로 저장</span></button>
      <button type="button" class="act act--danger" data-action="clear"><b>전체 삭제</b><span>이 기기에서만</span></button>
    </div>
    <div class="data-status">
      <span>거래 <b>${total.toLocaleString('ko-KR')}건</b></span>
      <span>지출 합계 <b>${man(app.rows.reduce((s, r) => (r.type === '수입' ? s : s + r.amount), 0))}</b></span>
      <span>마지막 백업 <b>${lastExport ? `${lastExport.getMonth() + 1}월 ${lastExport.getDate()}일` : '없음'}</b></span>
    </div>
    <p class="card__note">불러온 기록은 이 브라우저 안에만 저장돼요. 기기를 바꾸기 전에 백업을 내려받아 두세요. 같은 파일을 다시 올려도 중복으로 쌓이지 않아요.</p>
  </div>
</section>`;
}

/** 기간 지정 — 홈·패턴의 기간 막대와 같은 모양의 시작 달 ~ 끝 달 선택기 */
function listRangePicker(bounds, span) {
  if (!isMonth(bounds.min) || !isMonth(bounds.max)) return '';
  const list = monthSpanList(bounds.min, bounds.max);
  const from = isMonth(span.from) ? span.from : bounds.max;
  const to = isMonth(span.to) ? span.to : bounds.max;
  const opts = (sel) => list.map((m) => `<option value="${m}" ${m === sel ? 'selected' : ''}>${monthLabelKo(m)}</option>`).join('');
  return `
    <div class="rangebar" role="group" aria-label="내역 기간 직접 지정">
      <select id="list-range-from" class="rangebar__sel" data-listrange="from" aria-label="시작 달">${opts(from)}</select>
      <span class="rangebar__dash" aria-hidden="true">~</span>
      <select id="list-range-to" class="rangebar__sel" data-listrange="to" aria-label="끝 달">${opts(to)}</select>
    </div>`;
}
