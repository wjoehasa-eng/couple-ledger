/* 재무진단 — 대한민국 소비지표 비교(기준 수정 가능) + 입주 재무설계 시뮬레이터 */
import { BENCHMARKS, benchmarkCompare, scenarioContext, scenario } from './analytics.js';
import { won, man, esc, monthLabelKo } from './util.js';

export function diagnosisView(app) {
  const benchKey = app.bench === 'preschool' ? 'preschool' : 'all4';
  const bench = BENCHMARKS[benchKey];
  const edit = !!app.benchEdit;
  const cmp = benchmarkCompare(app.rows, 12, benchKey, app.benchCustom);
  const ctx = scenarioContext(app.rows, app.threshold);
  const sim = scenario(app.scenario, ctx);
  const maxBench = Math.max(...cmp.rows.map((r) => Math.max(r.ours, r.std)), 1);
  const totalRate = cmp.stdTotal ? cmp.oursTotal / cmp.stdTotal : 0;

  return `
<section class="screen">
  <div class="card">
    <div class="card__head">
      <h2 class="card__title">대한민국 소비지표 비교</h2>
      <div class="head-actions">
        ${cmp.customized && !edit ? '<span class="badge">수정한 기준</span>' : ''}
        ${edit
          ? `<button type="button" class="link-btn" data-act="bench-reset">초기화</button>
             <button type="button" class="link-btn link-btn--strong" data-act="bench-edit">완료</button>`
          : '<button type="button" class="link-btn" data-act="bench-edit">기준 수정</button>'}
      </div>
    </div>
    <div class="seg seg--sm" role="group" aria-label="비교 기준">
      <button type="button" class="seg__btn ${benchKey === 'all4' ? 'is-active' : ''}" data-bench="all4" aria-pressed="${benchKey === 'all4'}">4인 전체 평균</button>
      <button type="button" class="seg__btn ${benchKey === 'preschool' ? 'is-active' : ''}" data-bench="preschool" aria-pressed="${benchKey === 'preschool'}">내 목표 기준</button>
    </div>
    <p class="cat-mode-note">최근 12개월 월평균과 비교해요.${edit ? ' 항목별 기준값을 만원 단위로 고치면 합계·비율이 바로 다시 계산돼요.' : ''}</p>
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
            : `<div class="bench__std">기준 ${man(r.std)}${r.edited ? ` · 기본 ${man(r.defaultStd)}` : ''}</div>`}
        </div>`).join('')}
    </div>

    <p class="card__note">${esc(bench.note)} 이 가계부는 부부가 함께 쓰는 생활비만 담고 있어 개인 용돈·보험료·대출 이자는 따로 더해 비교해야 해요. 항목은 카테고리 이름을 기준으로 비슷한 항목끼리 묶었어요.</p>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">입주 재무설계</h2>
      <button type="button" class="link-btn" data-act="reset-sim">기본값</button>
    </div>
    <div class="fields">
      ${field('income', '월 가계소득 (세후)', app.scenario.income)}
      ${field('reserve', '입주 준비금 목표', app.scenario.reserve)}
      ${monthField('moveInMonth', '입주 예정일', app.scenario.moveInMonth)}
    </div>
    <p class="field-hint">준비 기간 <b>${sim.months}개월</b> · ${monthLabelKo(sim.moveInMonth)}까지</p>

    <div class="result ${sim.surplus < 0 ? 'result--warn' : ''}">
      <div class="result__label">${sim.surplus >= 0 ? '매달 남는 돈' : '매달 모자란 돈'}</div>
      <div class="result__big ${sim.surplus < 0 ? 'is-neg' : ''}">${won(Math.abs(sim.surplus))}</div>
      <div class="result__sub">
        ${resultSub(sim)}
      </div>
    </div>

    <div class="divider" style="margin:14px 0 6px"></div>
    <div class="kv"><span class="k">월 가계소득</span><b>${won(sim.income)}</b></div>
    <div class="kv"><span class="k">최근 3개월 경상 생활비</span><b>${won(sim.living)}</b></div>
    <div class="kv"><span class="k">일회성 큰 지출 (참고)</span><b>${won(sim.oneOff)}</b></div>
    <div class="kv"><span class="k">입주까지 남은 기간</span><b>${monthLabelKo(sim.moveInMonth)}까지 ${sim.months}개월</b></div>
    <div class="kv"><span class="k">그동안 모이는 돈</span><b>${sim.surplus > 0 ? man(sim.projected) : '–'}</b></div>
    <div class="kv"><span class="k">목표까지 매달 필요한 저축</span><b>${sim.needPerMonth == null ? '–' : `월 ${won(sim.needPerMonth)}`}</b></div>

    <ul class="insights">
      ${insights(sim, ctx).map((t) => `<li><span>${t}</span></li>`).join('')}
    </ul>
    <p class="card__note">생활비는 최근 3개월 기록에서 일회성 큰 지출을 뺀 값이에요. 입력값은 이 기기에만 저장돼요.</p>
  </div>
</section>`;
}

function diffBadge(r) {
  if (r.ours === 0) return '기록 없음';
  if (!r.std) return '기준 없음';
  return `${r.diff >= 0 ? '+' : '−'}${Math.abs(Math.round((r.rate - 1) * 100))}%`;
}

function resultSub(sim) {
  if (sim.months === 0) return '입주 예정일이 지나서 남은 기간이 없어요. 예정일을 다시 골라 주세요.';
  if (sim.surplus < 0) {
    return `생활비가 소득보다 매달 <b>${man(-sim.surplus)}</b> 많아서 이대로는 준비금을 모을 수 없어요.`;
  }
  const head = sim.surplus === 0
    ? '소득과 생활비가 같아 매달 모이는 돈이 없어요.'
    : `${monthLabelKo(sim.moveInMonth)}까지 <b>${sim.months}개월</b> 동안 약 <b>${man(sim.projected)}</b>이 모여요.`;
  if (!sim.reserve) return head;
  const tail = sim.gap >= 0
    ? ` 목표 ${man(sim.reserve)}보다 <b>${man(sim.gap)} 넉넉해요.</b>`
    : ` 목표 ${man(sim.reserve)}보다 <b>${man(-sim.gap)} 모자라요.</b>`;
  return head + tail;
}

function field(key, label, value) {
  return `
    <div class="field">
      <label for="sim-${key}">${label}</label>
      <div class="field__input">
        <input id="sim-${key}" type="number" inputmode="numeric" min="0" step="10" value="${value}" data-sim="${key}" aria-label="${label}">
        <span class="unit">만원</span>
      </div>
    </div>`;
}

function monthField(key, label, value) {
  return `
    <div class="field">
      <label for="sim-${key}">${label}</label>
      <div class="field__input">
        <input id="sim-${key}" class="field__month" type="month" min="2020-01" max="2099-12" value="${esc(value)}" data-sim="${key}" aria-label="${label}">
      </div>
    </div>`;
}

function insights(sim, ctx) {
  const out = [];
  out.push(`최근 3개월 기준 경상 생활비는 월 <b>${man(sim.living)}</b>, 일회성 큰 지출은 월 <b>${man(sim.oneOff)}</b>이에요.`);

  if (sim.surplus > 0) {
    out.push(`소득에서 생활비를 빼면 매달 <b>${man(sim.surplus)}</b>이 남아요.`);
  } else if (sim.surplus < 0) {
    out.push(`지금 구조로는 매달 <b>${man(-sim.surplus)}</b>이 모자라요. 일회성 지출을 먼저 정리해야 해요.`);
  }

  if (sim.months > 0 && sim.surplus > 0 && sim.coverage != null) {
    const pctCoverage = Math.round(sim.coverage * 100);
    out.push(sim.gap >= 0
      ? `${sim.months}개월 뒤에는 목표의 <b>${pctCoverage}%</b>가 모여요. 매달 ${man(sim.needPerMonth)}씩 떼어 두면 딱 맞아요.`
      : `${sim.months}개월 뒤에는 목표의 <b>${pctCoverage}%</b>만 모여요. 목표까지 매달 <b>${man(sim.needPerMonth)}</b>이 필요해요.`);
  }

  if (sim.oneOff > sim.living * 0.3) {
    out.push('일회성 큰 지출이 경상 생활비의 30%를 넘어요. 큰 지출이 몰리는 달은 적립을 잠시 멈추는 계획이 안전해요.');
  }
  return out;
}
