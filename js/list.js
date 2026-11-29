/* 내역 — 검색·필터·정렬 + 데이터 관리 */
import { won, man, esc, dateLabel, dowLabel, colorAt } from './util.js';

function optionList(values, selected, allLabel) {
  return `<option value="">${allLabel}</option>` + values.map((v) =>
    `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(v)}</option>`).join('');
}

export function filterRows(app) {
  const f = app.list;
  const q = f.q.trim().toLowerCase();
  let rows = app.rows.filter((r) => {
    if (f.subject && r.subject !== f.subject) return false;
    if (f.writer && r.writer !== f.writer) return false;
    if (f.category && r.category !== f.category) return false;
    if (f.month && r.date.slice(0, 7) !== f.month) return false;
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
  const sum = rows.reduce((s, r) => s + r.amount, 0);

  let html = `
  <div class="list-head">
    <b>${rows.length.toLocaleString('ko-KR')}건</b>
    <span>합계 ${won(sum)}</span>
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
      const daySum = items.reduce((s, r) => s + r.amount, 0);
      return `
      <div class="tx-group">
        <div class="tx-day"><b>${dateLabel(date)} ${dowLabel(date)}</b><span>${won(daySum)}</span></div>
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

export function listView(app) {
  const months = [...new Set(app.rows.map((r) => r.date.slice(0, 7)))].sort().reverse();
  const cats = [...new Set(app.rows.map((r) => r.category))].sort((a, b) => a.localeCompare(b, 'ko'));
  const subjects = [...new Set(app.rows.map((r) => r.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const writers = [...new Set(app.rows.map((r) => r.writer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const f = app.list;
  const total = app.rows.length;
  const lastExport = app.meta.lastExportAt ? new Date(app.meta.lastExportAt) : null;
  const isDemo = !!app.meta.demo;

  return `
<section class="screen">
  <div class="filters">
    <div class="search">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      <input type="search" placeholder="메모·카테고리·주체 검색" value="${esc(f.q)}" data-search aria-label="내역 검색">
    </div>
    <div class="chiprow">
      <select class="select-chip ${f.month ? 'is-on' : ''}" data-filter="month" aria-label="월 필터">${optionList(months, f.month, '전체 월')}</select>
      <select class="select-chip ${f.subject ? 'is-on' : ''}" data-filter="subject" aria-label="주체 필터">${optionList(subjects, f.subject, '주체 전체')}</select>
      <select class="select-chip ${f.writer ? 'is-on' : ''}" data-filter="writer" aria-label="입력자 필터">${optionList(writers, f.writer, '입력자 전체')}</select>
      <select class="select-chip ${f.category ? 'is-on' : ''}" data-filter="category" aria-label="카테고리 필터">${optionList(cats, f.category, '카테고리 전체')}</select>
    </div>
    <div class="chiprow">
      <button type="button" class="chip ${f.sort === 'date' ? 'is-on' : 'chip--ghost'}" data-sort="date">최신순</button>
      <button type="button" class="chip ${f.sort === 'amount' ? 'is-on' : 'chip--ghost'}" data-sort="amount">금액 큰 순</button>
      ${(f.q || f.month || f.subject || f.writer || f.category) ? '<button type="button" class="chip chip--ghost" data-act="filter-reset">필터 초기화</button>' : ''}
    </div>
  </div>

  <div id="listBody">${listBody(app)}</div>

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
      <span>합계 <b>${man(app.rows.reduce((s, r) => s + r.amount, 0))}</b></span>
      <span>마지막 백업 <b>${lastExport ? `${lastExport.getMonth() + 1}월 ${lastExport.getDate()}일` : '없음'}</b></span>
    </div>
    <p class="card__note">불러온 기록은 이 브라우저 안에만 저장돼요. 기기를 바꾸기 전에 백업을 내려받아 두세요. 같은 파일을 다시 올려도 중복으로 쌓이지 않아요.</p>
  </div>
</section>`;
}
