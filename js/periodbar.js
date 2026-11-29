/* 기간 선택 바 — 홈·패턴이 같이 쓴다.
   '기간 지정'을 고르면 바로 아래에 시작 달 ~ 끝 달 선택기가 펼쳐진다. */
import { PERIODS, dataBounds, periodRange, filterRange, summarize, isMonth } from './analytics.js';
import { monthLabel, monthLabelKo, monthSpanList } from './util.js';

export function periodBar(app) {
  const bounds = dataBounds(app.rows);
  const { from, to } = periodRange(app.period, bounds, app.custom);
  const months = summarize(filterRange(app.rows, from, to)).months;
  const custom = app.period === 'CUSTOM';

  return `
  <div class="periodbar">
    <div class="seg seg--five" role="tablist" aria-label="조회 기간">
      ${PERIODS.map((p) => `<button type="button" class="seg__btn ${app.period === p.id ? 'is-active' : ''}" data-period="${p.id}" role="tab" aria-selected="${app.period === p.id}">${p.label}</button>`).join('')}
    </div>
    ${custom ? rangePicker(bounds, from, to) : ''}
    <p class="periodbar__meta">${from ? `${monthLabel(from)} – ${monthLabel(to)} · ${months}개월` : '기록 없음'}</p>
  </div>`;
}

/** 달 목록 옵션 — 기록이 있는 첫 달부터 마지막 달까지 */
function monthOptions(list, selected) {
  return list.map((m) => `<option value="${m}" ${m === selected ? 'selected' : ''}>${monthLabelKo(m)}</option>`).join('');
}

function rangePicker(bounds, from, to) {
  if (!from || !isMonth(bounds.min) || !isMonth(bounds.max)) return '';
  const list = monthSpanList(bounds.min, bounds.max);
  return `
    <div class="rangebar" role="group" aria-label="기간 직접 지정">
      <select id="range-from" class="rangebar__sel" data-range="from" aria-label="시작 달">${monthOptions(list, from)}</select>
      <span class="rangebar__dash" aria-hidden="true">~</span>
      <select id="range-to" class="rangebar__sel" data-range="to" aria-label="끝 달">${monthOptions(list, to)}</select>
    </div>`;
}
