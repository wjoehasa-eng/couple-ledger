/* 재무진단 — 대한민국 소비지표 비교 + 입주·육아 재무설계 시뮬레이터 */
import { BENCHMARKS, benchmarkCompare, scenarioContext, scenario, monthCount } from './analytics.js';
import { won, man, pct, esc, monthLabel } from './util.js';

export function diagnosisView(app) {
  const benchKey = app.bench === 'preschool' ? 'preschool' : 'all4';
  const bench = BENCHMARKS[benchKey];
  const cmp = benchmarkCompare(app.rows, 12, benchKey);
  const ctx = scenarioContext(app.rows, app.threshold);
  const sim = scenario(app.scenario, ctx);
  const maxBench = Math.max(...cmp.rows.map((r) => Math.max(r.ours, r.std)), 1);
  const totalRate = cmp.stdTotal ? cmp.oursTotal / cmp.stdTotal : 0;

  return `
<section class="screen">
  <div class="card">
    <div class="card__head">
      <h2 class="card__title">대한민국 소비지표 비교</h2>
      <span class="tiny muted">최근 12개월</span>
    </div>
    <div class="seg seg--sm" role="group" aria-label="비교 기준">
      <button type="button" class="seg__btn ${benchKey === 'all4' ? 'is-active' : ''}" data-bench="all4" aria-pressed="${benchKey === 'all4'}">4인 전체 평균</button>
      <button type="button" class="seg__btn ${benchKey === 'preschool' ? 'is-active' : ''}" data-bench="preschool" aria-pressed="${benchKey === 'preschool'}">미취학 맞춤</button>
    </div>
    <div class="result">
      <div class="result__label">${bench.short} 대비</div>
      <div class="result__big">${totalRate ? Math.round(totalRate * 100) + '%' : '–'}</div>
      <div class="result__sub">우리 가계부 월평균 <b>${won(cmp.oursTotal)}</b> · ${bench.short} <b>${won(bench.total)}</b></div>
    </div>
    <div class="bench-legend" style="margin-top:16px">
      <span><i style="background:#3182F6"></i>우리 가계부 월평균</span>
      <span><i style="background:#C9D6E4"></i>${bench.short}</span>
    </div>
    <div class="bench-list">
      ${cmp.rows.map((r) => `
        <div class="bench__row">
          <div class="bench__top">
            <span class="bench__name">${esc(r.name)}</span>
            <span class="bench__diff ${r.diff >= 0 ? 'over' : 'under'}">${r.ours === 0 ? '기록 없음' : `${r.diff >= 0 ? '+' : '−'}${Math.abs(Math.round((r.rate - 1) * 100))}%`}</span>
            <span class="bench__ours">${r.ours ? man(r.ours) : '–'}</span>
          </div>
          <div class="bench__bars">
            <div class="bbar bbar--ours"><span style="width:${(r.ours / maxBench) * 100}%"></span></div>
            <div class="bbar bbar--std"><span style="width:${(r.std / maxBench) * 100}%"></span></div>
          </div>
          <div class="bench__std">기준 ${man(r.std)}</div>
        </div>`).join('')}
    </div>

    <p class="card__note">${esc(bench.note)} 이 가계부는 부부가 함께 쓰는 생활비만 담고 있어 개인 용돈·보험료·대출 이자는 따로 더해 비교해야 해요. 항목은 카테고리 이름을 기준으로 비슷한 항목끼리 묶었어요.</p>
  </div>

  <div class="card">
    <div class="card__head">
      <h2 class="card__title">입주·육아 재무설계</h2>
      <button type="button" class="link-btn" data-act="reset-sim">기본값</button>
    </div>
    <div class="fields">
      ${field('income', '월 가계소득 (세후)', app.scenario.income)}
      ${field('fixed', '월 고정 저축·상환', app.scenario.fixed)}
      ${field('eduUp', '교육비 증가 예상', app.scenario.eduUp)}
      ${field('reserve', '입주 준비금 목표', app.scenario.reserve)}
      ${field('months', '준비 기간', app.scenario.months, '개월')}
    </div>

    <div class="result ${sim.surplus < 0 ? 'result--warn' : ''}">
      <div class="result__label">${sim.surplus >= 0 ? '매달 남는 돈' : '매달 모자란 돈'}</div>
      <div class="result__big ${sim.surplus < 0 ? 'is-neg' : ''}">${won(Math.abs(sim.surplus))}</div>
      <div class="result__sub">
        ${sim.monthsNeeded
          ? `${man(sim.reserve)} 목표까지 약 <b>${sim.monthsNeeded}개월</b>${sim.monthsNeeded <= sim.months ? ' · 목표 기간 안에 가능해요' : ` · 목표보다 ${sim.monthsNeeded - sim.months}개월 더 걸려요`}`
          : '지금 구조로는 매달 적자라 준비금을 모을 수 없어요'}
      </div>
    </div>

    <div class="divider" style="margin:14px 0 6px"></div>
    <div class="kv"><span class="k">최근 3개월 경상 생활비</span><b>${won(sim.living)}</b></div>
    <div class="kv"><span class="k">일회성 큰 지출 (참고)</span><b>${won(sim.oneOff)}</b></div>
    <div class="kv"><span class="k">고정 저축·상환</span><b>${won(sim.fixed)}</b></div>
    <div class="kv"><span class="k">교육비 증가분</span><b>${won(sim.eduUp)}</b></div>
    <div class="kv"><span class="k">월 지출 합계</span><b>${won(sim.spend)}</b></div>
    <div class="kv"><span class="k">목표 기간 내 필요 저축</span><b>월 ${won(sim.needPerMonth)}</b></div>

    <ul class="insights">
      ${insights(sim, ctx).map((t) => `<li><span>${t}</span></li>`).join('')}
    </ul>
    <p class="card__note">생활비는 최근 3개월 기록에서 일회성 큰 지출을 뺀 값이에요. 입력값은 이 기기에만 저장돼요.</p>
  </div>
</section>`;
}

function field(key, label, value, unit = '만원') {
  return `
    <div class="field">
      <label for="sim-${key}">${label}</label>
      <div class="field__input">
        <input id="sim-${key}" type="number" inputmode="numeric" min="0" step="10" value="${value}" data-sim="${key}" aria-label="${label}">
        <span class="unit">${unit}</span>
      </div>
    </div>`;
}

function insights(sim, ctx) {
  const out = [];
  out.push(`최근 3개월 기준 경상 생활비는 월 <b>${man(sim.living)}</b>, 일회성 큰 지출은 월 <b>${man(sim.oneOff)}</b>이에요.`);

  if (sim.surplus >= 0) {
    out.push(`소득에서 생활비·고정 저축·교육비 증가분을 빼면 월 <b>${man(sim.surplus)}</b>이 남아요.`);
  } else {
    out.push(`지금 구조로는 매달 <b>${man(Math.abs(sim.surplus))}</b>이 모자라요. 고정 저축을 줄이거나 일회성 지출을 먼저 정리해야 해요.`);
  }

  if (sim.monthsNeeded) {
    out.push(`목표 기간 ${sim.months}개월 안에 모으려면 월 <b>${man(sim.needPerMonth)}</b>을 저축해야 해요. 지금 속도로는 ${sim.monthsNeeded}개월이 걸려요.`);
  }

  if (ctx.eduMonthly > 0) {
    out.push(`지난 1년 교육비는 월평균 <b>${man(ctx.eduMonthly)}</b>이었어요. 여기에 증가분 ${man(sim.eduUp)}을 더해 계산했어요.`);
  }

  if (sim.oneOff > sim.living * 0.3) {
    out.push('일회성 큰 지출이 경상 생활비의 30%를 넘어요. 큰 지출이 몰리는 달은 준비금 적립을 잠시 멈추는 계획이 안전해요.');
  }
  return out;
}
