/* 재무진단 — 소비지표 비교(기준 수정 가능) + 월별 남는 돈 */
import { BENCHMARKS, benchmarkCompare, monthlyBalance } from './analytics.js';
import { won, man, esc, monthLabel, monthLabelKo } from './util.js';

const PENCIL = '<svg class="pill-ic" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11.3 2.2a1.4 1.4 0 0 1 2 2L5.6 11.9l-2.7.8.8-2.7 7.6-7.8Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';

export function diagnosisView(app) {
  const benchKey = app.bench === 'preschool' ? 'preschool' : 'all4';
  const bench = BENCHMARKS[benchKey];
  // 4인 전체 평균은 국가데이터처 공식 통계라 고칠 수 없다 — 수정은 '내 목표 기준'에서만.
  const editable = benchKey === 'preschool';
  const edit = editable && !!app.benchEdit;
  const cmp = benchmarkCompare(app.rows, 12, benchKey, editable ? app.benchCustom : null);
  const maxBench = Math.max(...cmp.rows.map((r) => Math.max(r.ours, r.std)), 1);
  const totalRate = cmp.stdTotal ? cmp.oursTotal / cmp.stdTotal : 0;
  const mb = monthlyBalance(app.rows, app.monthlyIncome, app.incomeMonth);

  return `
<section class="screen">
  <div class="card">
    <div class="card__head">
      <h2 class="card__title">대한민국 소비지표 비교</h2>
      ${editable ? `<div class="head-actions">
        ${edit
          ? `<button type="button" class="pill-btn pill-btn--ghost" data-act="bench-reset">초기화</button>
             <button type="button" class="pill-btn pill-btn--primary" data-act="bench-edit">완료</button>`
          : `<button type="button" class="pill-btn pill-btn--primary" data-act="bench-edit" aria-label="기준 수정">${PENCIL}기준 수정</button>`}
      </div>` : ''}
    </div>
    <div class="seg seg--sm" role="group" aria-label="비교 기준">
      <button type="button" class="seg__btn ${benchKey === 'all4' ? 'is-active' : ''}" data-bench="all4" aria-pressed="${benchKey === 'all4'}">4인 전체 평균</button>
      <button type="button" class="seg__btn ${benchKey === 'preschool' ? 'is-active' : ''}" data-bench="preschool" aria-pressed="${benchKey === 'preschool'}">내 목표 기준</button>
    </div>
    <p class="cat-mode-note">${cmp.customized && !edit ? '<span class="badge">수정한 기준</span> ' : ''}${cmp.from && cmp.to ? `최근 12개월(${monthLabel(cmp.from)}–${monthLabel(cmp.to)}) ` : '최근 12개월 '}월평균과 비교해요.${cmp.partial ? ' 이번 달은 아직 진행 중이라 빼고 계산했어요.' : ''}${edit ? ' 항목별 기준값을 만원 단위로 고치면 합계·비율이 바로 다시 계산돼요.' : editable ? ' 기준 금액을 누르면 항목별로 고칠 수 있어요.' : ' 국가데이터처 공식 통계라 기준 금액은 고칠 수 없어요.'}</p>
    <div class="result">
      <div class="result__label">${esc(bench.short)} 대비</div>
      <div class="result__big">${totalRate ? Math.round(totalRate * 100) + '%' : '–'}</div>
      <div class="result__sub">우리 가계부 월평균 <b>${won(cmp.oursTotal)}</b> · ${esc(bench.short)} <b>${won(cmp.stdTotal)}</b></div>
    </div>
    <div class="bench-legend" style="margin-top:16px">
      <span><i style="background:#3182F6"></i>우리 가계부 월평균</span>
      <span><i style="background:#C9D6E4"></i>${esc(bench.short)}</span>
    </div>
    <div class="bench-list">
      ${cmp.rows.map((r) => `
        <div class="bench__row">
          <div class="bench__top">
            <span class="bench__name">${esc(r.name)}</span>
            <span class="bench__diff ${r.diff >= 0 ? 'over' : 'under'}">${diffBadge(r)}</span>
            <span class="bench__ours">${r.ours ? man(r.ours) : '–'}</span>
          </div>
          <div class="bench__bars">
            <div class="bbar bbar--ours"><span style="width:${(r.ours / maxBench) * 100}%"></span></div>
            <div class="bbar bbar--std"><span style="width:${(r.std / maxBench) * 100}%"></span></div>
          </div>
          ${edit
            ? `<div class="bench__std bench__std--edit">
                 <span>기준</span>
                 <input class="bench__input" id="bench-std-${esc(r.id)}" type="number" inputmode="decimal" min="0" step="any" value="${r.std / 10000}" data-benchstd="${esc(r.id)}" data-default="${r.defaultStd / 10000}" aria-label="${esc(r.name)} 기준 (만원)">
                 <span>만원</span>
                 <button type="button" class="mini-reset" data-act="bench-reset-item" data-benchid="${esc(r.id)}" aria-label="${esc(r.name)} 기준 초기화">초기화</button>
               </div>`
            : editable
            ? `<button type="button" class="bench__std bench__std--tap" data-act="bench-edit-row" data-benchid="${esc(r.id)}" aria-label="${esc(r.name)} 기준 수정">
                 기준 ${man(r.std)}${r.edited ? ` · 기본 ${man(r.defaultStd)}` : ''}<span class="bench__pencil">${PENCIL}</span>
               </button>`
            : `<span class="bench__std bench__std--ro">기준 ${man(r.std)}</span>`}
        </div>`).join('')}
    </div>

    <p class="card__note">${esc(bench.note)} 이 가계부는 부부가 함께 쓰는 생활비만 담고 있어 개인 용돈·대출 이자는 따로 더해 비교해야 해요.${cmp.excludedMonthly ? ` 보험료 월 ${man(cmp.excludedMonthly)}은 어느 항목에도 섞지 않고 비교에서 뺐어요.` : ''} ${benchKey === 'preschool' ? '항목은 피클 정리(장보기·구독 보정 포함) 기준으로 묶었어요.' : '항목은 카테고리 이름을 기준으로 비슷한 항목끼리 묶었어요.'}</p>
  </div>

  ${balanceCard(app, mb)}
</section>`;
}

/* ---------- 월별 남는 돈 ---------- */

function balanceCard(app, mb) {
  if (!mb.month) {
    return `
  <div class="card">
    <div class="card__head"><h2 class="card__title">월별 남는 돈</h2></div>
    <p class="tiny muted">기록을 불러오면 달마다 남는 돈을 계산해 드려요.</p>
  </div>`;
  }

  const idx = mb.months.indexOf(mb.month);
  const older = mb.months[idx + 1] || null;   // 목록은 최신 → 과거 순
  const newer = mb.months[idx - 1] || null;
  const estimated = mb.saved == null;

  const listed = (mb.entered.length ? mb.entered : mb.months.slice(0, 6)).slice(0, 12);
  const sumIncome = mb.entered.slice(0, 12).reduce((s, m) => s + Number(app.monthlyIncome[m]), 0);
  const sumSpend = mb.entered.slice(0, 12).reduce((s, m) => s + (spendOf(app, m)), 0);

  return `
  <div class="card mi">
    <div class="card__head">
      <h2 class="card__title">월별 남는 돈</h2>
      <span class="tiny muted">가계소득 − 그 달 지출</span>
    </div>

    <div class="mi-month">
      <button type="button" class="mi-month__nav" data-act="mi-prev" aria-label="이전 달" ${older ? '' : 'disabled'}>‹</button>
      <select class="mi-month__sel" id="mi-month" data-mi-month aria-label="볼 달">
        ${mb.months.map((m) => `<option value="${m}" ${m === mb.month ? 'selected' : ''}>${monthLabelKo(m)}</option>`).join('')}
      </select>
      <button type="button" class="mi-month__nav" data-act="mi-next" aria-label="다음 달" ${newer ? '' : 'disabled'}>›</button>
    </div>

    <div class="field mi-income">
      <label for="mi-income">월 가계소득 (세후)</label>
      <div class="field__input">
        <input id="mi-income" type="number" inputmode="numeric" min="0" step="10" value="${mb.saved == null ? '' : mb.saved}" placeholder="${mb.fallback}" data-mi-income aria-label="월 가계소득 (세후, 만원)">
        <span class="unit">만원</span>
      </div>
    </div>
    <p class="field-hint" id="mi-state">
      ${estimated
        ? (mb.fallbackIsDefault
          ? `<span class="mi-state is-empty">미입력</span> · 소득 미입력 시 기본 <b>${man(mb.fallback * 10000)} 원</b> 기준으로 계산했어요.`
          : `<span class="mi-state is-empty">미입력</span> · 아직 이 달 소득을 넣지 않아 최근 입력값 <b>${man(mb.fallback * 10000)}</b>으로 계산했어요.`)
        : `<span class="mi-state">입력됨</span> · 입력한 금액은 <b>이 달에만</b> 저장돼요.`}
    </p>

    <div class="mi-lines">
      <div class="kv"><span class="k">이 달 가계부 지출</span><b id="mi-spend">${won(mb.spent)}</b></div>
      <div class="kv"><span class="k">이 달 가계소득</span><b>${won(mb.incomeMan * 10000)}</b></div>
    </div>

    <div class="result ${mb.left < 0 ? 'result--warn' : ''}">
      <div class="result__label">지출 후 ${mb.left < 0 ? '모자란 돈' : '남는 돈'}${estimated ? (mb.fallbackIsDefault ? ` (소득 미입력 시 기본 ${man(mb.fallback * 10000)} 원 기준)` : ' (추정)') : ''}</div>
      <div class="result__big ${mb.left < 0 ? 'is-neg' : ''}" id="mi-left">${won(Math.abs(mb.left))}</div>
      <div class="result__sub">${balanceSub(mb, estimated)}</div>
    </div>

    <div class="divider" style="margin:16px 0 10px"></div>
    <h4 class="mi-table__title">${mb.entered.length ? `소득을 넣은 달 <span>${mb.entered.length}개월</span>` : '최근 달 <span>소득을 넣으면 남는 돈이 쌓여요</span>'}</h4>
    <div class="mi-table">
      <div class="mi-table__row mi-table__row--head">
        <span>월</span><span>소득</span><span>지출</span><span>남는 돈</span>
      </div>
      ${listed.map((m) => {
        const saved = mb.entered.includes(m) ? Number(app.monthlyIncome[m]) : null;
        const spent = spendOf(app, m);
        const left = saved == null ? null : Math.round(saved * 10000) - spent;
        return `
        <button type="button" class="mi-table__row ${m === mb.month ? 'is-sel' : ''}" data-act="mi-pick" data-month="${m}">
          <span class="mi-table__m">${shortMonth(m)}</span>
          <span>${saved == null ? '–' : man(saved * 10000)}</span>
          <span>${man(spent)}</span>
          <span class="${left != null && left < 0 ? 'is-neg' : ''}">${left == null ? '–' : man(left)}</span>
        </button>`;
      }).join('')}
      ${mb.entered.length ? `
      <div class="mi-table__row mi-table__row--sum">
        <span>합계</span>
        <span>${man(sumIncome * 10000)}</span>
        <span>${man(sumSpend)}</span>
        <span class="${sumIncome * 10000 - sumSpend < 0 ? 'is-neg' : ''}">${man(sumIncome * 10000 - sumSpend)}</span>
      </div>` : ''}
    </div>
    <p class="card__note">소득은 달마다 따로 저장되고, 지출은 그 달 가계부 기록을 그대로 더한 값이에요. 입력한 소득은 백업 파일과 기기 간 연결에 함께 담겨 다른 기기에서도 같은 금액으로 보여요.</p>
  </div>`;
}

function spendOf(app, month) {
  let sum = 0;
  for (const r of app.rows) {
    if (r.type !== '수입' && r.date.slice(0, 7) === month) sum += r.amount;
  }
  return sum;
}

function shortMonth(m) {
  const [y, mm] = m.split('-');
  return `${y.slice(2)}.${mm}`;
}

function balanceSub(mb, estimated) {
  if (mb.left < 0) {
    return `이 달은 지출이 소득보다 <b>${won(-mb.left)}</b> 많아요.`;
  }
  if (!estimated) return '입력한 소득에서 이 달 지출을 뺀 금액이에요.';
  return mb.fallbackIsDefault
    ? `이 달 소득을 아직 안 넣어 기본 ${man(mb.fallback * 10000)} 원으로 계산했어요. 소득을 넣으면 바로 다시 계산해요.`
    : '이 달 소득을 아직 안 넣어 최근 금액으로 계산했어요.';
}

function diffBadge(r) {
  if (r.ours === 0) return '기록 없음';
  if (!r.std) return '기준 없음';
  return `${r.diff >= 0 ? '+' : '−'}${Math.abs(Math.round((r.rate - 1) * 100))}%`;
}
