/* 우리집 가계부 — 앱 셸, 탭, 가져오기/내보내기 */
import { loadAll, mergeRows, clearTx, getMeta, setMeta, buildBackup, sanitizeIncome } from './store.js';
import { parseCsv, parseBackup } from './csv.js';
import { buildDemoRows } from './demo.js';
import { homeView } from './home.js';
import { patternView, sortRecurring } from './pattern.js';
import { diagnosisView } from './diagnosis.js';
import { listView, listBody, filterRows, writerCardBody, hasListFilter } from './list.js';
import { getSyncUrl, captureFromLocation, buildSyncLink, pullSync, pushSync, clearSyncUrl } from './sync.js';
import { getSecretSheetUrl, setSecretSheetUrl, clearSecretSheetUrl, captureSecretSheetFromLocation, buildSecretSheetLink, normalizeSecretSheetUrl, pullSecretSheet, pushSecretSheet, mergeSecretRows } from './secret-sheet.js';
import { dataBounds, normalizeCustomRange, monthlyBalance, isMonth, recurringStats, periodRange, filterRange, layerStats, benchmarkCompare } from './analytics.js';
import { KRW, won, man, esc, download, debounce, addMonths } from './util.js';

/* 화면 선택 취향은 이 기기의 localStorage에만 남긴다 (기록이 아니라 보기 설정) */
const LS_BENCH = 'couple_ledger_bench_v1';
const LS_CAT = 'couple_ledger_catmode_v1';
const LS_VARONLY = 'couple_ledger_varonly_v1';
const LS_BENCH_CUSTOM = 'couple_ledger_bench_custom_v1';
const LS_RANGE = 'couple_ledger_period_range_v1';
const LS_INCOME = 'couple_ledger_monthly_income_v1';
/* 잠금 항목 — 이 기기 localStorage에 둔다. 백업·동기화(#s=)에는 절대 담지 않는다.
   잠금 시트(#l=)를 연결하면 같은 잠금 항목만 그 시트와 오간다. */
const LS_SECRET_ROWS = 'couple_ledger_secret_rows_v1';
const LS_SECRET_ACTIVE = 'couple_ledger_secret_active_v1';

function readJson(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch (e) { return null; }
}

function writeJson(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

/* 고친 기준값은 { all4: { food: 80, ... }, preschool: {...} } (만원) */
function readBenchCustom() {
  const v = readJson(LS_BENCH_CUSTOM);
  if (!v) return {};
  const out = {};
  for (const key of ['all4', 'preschool']) {
    if (!v[key] || typeof v[key] !== 'object') continue;
    const set = {};
    for (const [id, raw] of Object.entries(v[key])) {
      const n = Number(raw);
      if (isFinite(n) && n >= 0) set[id] = n;
    }
    if (Object.keys(set).length) out[key] = set;
  }
  return out;
}

/** 잠금 항목 읽기 — 기기에 저장된 것만. 형식이 깨진 줄은 버린다. */
function readSecretRows() {
  const raw = readJson(LS_SECRET_ROWS);
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.rows) ? raw.rows : []);
  const out = [];
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    if (!isMonth(String(r.date || '').slice(0, 7)) || String(r.date).length !== 10) continue;
    const amount = Math.round(Number(r.amount));
    if (!isFinite(amount) || amount <= 0) continue;
    out.push({
      id: String(r.id || ('s' + out.length + Date.now())),
      date: String(r.date),
      amount,
      category: String(r.category || '기타'),
      memo: String(r.memo || ''),
      subject: '',
      writer: '',
      secret: true,
      createdAt: String(r.createdAt || ''),
      updatedAt: String(r.updatedAt || ''),
    });
  }
  return out;
}

function saveSecretRows() {
  writeJson(LS_SECRET_ROWS, app.secretRows);
}

function readSecretActive() {
  try { return localStorage.getItem(LS_SECRET_ACTIVE) === '1'; } catch (e) { return false; }
}

function writeSecretActive(on) {
  try { localStorage.setItem(LS_SECRET_ACTIVE, on ? '1' : '0'); } catch (e) {}
}

/** 화면이 보는 app.rows = 평소 기록 + (스위치를 켴 때만) 잠금 항목 */
function applySecretRows() {
  const base = app.baseRows || [];
  app.rows = app.secretActive && app.secretRows.length ? base.concat(app.secretRows) : base;
}

/** 기간 지정 값 — { from: 'YYYY-MM', to: 'YYYY-MM' } */
function readRange() {
  const v = readJson(LS_RANGE);
  if (!v || !isMonth(v.from) || !isMonth(v.to)) return null;
  return { from: v.from, to: v.to };
}

/** 월별 가계소득 — { '2026-11': 650 } (만원) */
function readIncome() {
  return sanitizeIncome(readJson(LS_INCOME));
}

function readChoice(key, fallback, allowed) {
  try {
    const v = localStorage.getItem(key);
    return allowed.includes(v) ? v : fallback;
  } catch (e) { return fallback; }
}

function writeChoice(key, value) {
  try { localStorage.setItem(key, value); } catch (e) {}
}

/* 소비지표 기준값 수정 — 고친 값은 이 기기 localStorage에만 남긴다 */
function setBenchValue(key, id, value) {
  if (key !== 'preschool') return;   // 4인 전체 평균(공식 통계)은 고칠 수 없다
  const custom = { ...(app.benchCustom || {}) };
  custom[key] = { ...(custom[key] || {}), [id]: value };
  app.benchCustom = custom;
  writeJson(LS_BENCH_CUSTOM, custom);
}

function resetBench(key, id) {
  const custom = { ...(app.benchCustom || {}) };
  if (id) {
    const cur = { ...(custom[key] || {}) };
    delete cur[id];
    if (Object.keys(cur).length) custom[key] = cur;
    else delete custom[key];
  } else {
    delete custom[key];
  }
  app.benchCustom = custom;
  writeJson(LS_BENCH_CUSTOM, Object.keys(custom).length ? custom : null);
}

/** 내역 화면의 필터·정렬 상태 — 초기화할 때도 이 모양을 쓴다 */
function defaultListState() {
  return { q: '', subject: '', writer: '', category: '', group: '', month: '', period: 'ALL', custom: null, sort: 'date', limit: 100 };
}

const app = {
  rows: [],
  baseRows: [],
  meta: {},
  tab: 'home',
  period: 'ALL',
  threshold: 400000,
  bench: readChoice(LS_BENCH, 'preschool', ['all4', 'preschool']),
  catMode: readChoice(LS_CAT, 'raw', ['raw', 'clean']),
  varOnly: readChoice(LS_VARONLY, 'on', ['on', 'off']) !== 'off',
  benchCustom: readBenchCustom(),
  secretRows: readSecretRows(),
  secretActive: readSecretActive(),
  benchEdit: false,
  custom: readRange(),
  monthlyIncome: readIncome(),
  incomeMonth: null,
  thrOpen: false,
  chartMonth: null,
  openCat: null,
  openRec: null,
  catAll: false,
  recOpen: false,
  recSort: 'months',
  list: defaultListState(),
  syncUrl: null,
  syncOk: false,
  syncError: null,
  syncStats: null,
  syncAt: null,
  /* 잠금 시트(#l=) — 공동 링크와 완전히 따로 다룬다 */
  secretSheetUrl: getSecretSheetUrl(),
  secretSheetState: getSecretSheetUrl() ? 'on' : 'off',
  secretSheetAt: null,
  secretSheetMsg: '',
  secretSheetBusy: false,
};

/* 잠금 시트 입력창에 치던 값 — 시트를 다시 그려도 지우지 않는다 */
let secretSheetInput = '';
let secretPushTimer = null;

/* ---------- 기간 지정 · 월별 소득 ---------- */

/** 기간 지정 달 바꾸기 — 방금 고른 쪽을 기준으로 from <= to를 맞추고 기록 범위 안으로 다듬는다 */
function applyRange(key, raw, commit) {
  const bounds = dataBounds(app.rows);
  if (!isMonth(raw)) {
    if (commit) { app.custom = normalizeCustomRange(app.custom, bounds); render(); }
    return;
  }
  const next = { ...(app.custom || {}) };
  next[key] = raw;
  if (!isMonth(next.from)) next.from = raw;
  if (!isMonth(next.to)) next.to = raw;
  if (key === 'from' && next.from > next.to) next.to = next.from;
  if (key === 'to' && next.to < next.from) next.from = next.to;
  app.custom = normalizeCustomRange(next, bounds);
  writeJson(LS_RANGE, app.custom);
  persistMeta();
  render();
}

/** 내역 기간 지정 달 바꾸기 — 방금 고른 쪽을 기준으로 from <= to를 맞춘다 */
function applyListRange(key, raw) {
  const bounds = dataBounds(app.rows);
  if (!isMonth(raw)) return;
  const next = { ...normalizeCustomRange(app.list.custom, bounds) };
  next[key] = raw;
  if (key === 'from' && next.from > next.to) next.to = next.from;
  if (key === 'to' && next.to < next.from) next.from = next.to;
  app.list.custom = normalizeCustomRange(next, bounds);
  app.list.period = 'CUSTOM';
  app.list.month = '';
  app.list.limit = 100;
  render();
}

/** 월별 남는 돈이 보고 있는 달 — 아직 안 골랐으면 기록의 마지막 달 */
function incomeMonthNow() {
  if (isMonth(app.incomeMonth)) return app.incomeMonth;
  const b = dataBounds(app.rows);
  return b.max || null;
}

/** 그 달의 가계소득(만원)을 저장한다. value가 null이면 지운다. */
function setIncome(month, value) {
  if (!isMonth(month)) return;
  const next = { ...(app.monthlyIncome || {}) };
  if (value == null) delete next[month];
  else next[month] = value;
  app.monthlyIncome = sanitizeIncome(next);
  writeJson(LS_INCOME, Object.keys(app.monthlyIncome).length ? app.monthlyIncome : null);
}

/** 다른 기기·백업에서 받은 월별 소득을 더한다 — 이 기기에서 직접 넣은 값이 우선 */
function mergeIncome(remote) {
  const incoming = sanitizeIncome(remote);
  if (!Object.keys(incoming).length) return;
  const merged = { ...incoming, ...(app.monthlyIncome || {}) };
  app.monthlyIncome = sanitizeIncome(merged);
  writeJson(LS_INCOME, app.monthlyIncome);
}

/* ---------- 동기화 링크 ---------- */

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

const TITLES = { home: '우리집 가계부', pattern: '소비 패턴', diagnosis: '재무 진단', list: '내역' };

const $ = (sel) => document.querySelector(sel);
const viewEl = $('#view');
const titleEl = $('#appTitle');
const tabbar = $('#tabbar');
const overlay = $('#overlayRoot');
const toastEl = $('#toast');
const demoTag = $('#demoTag');
const btnSecret = $('#btnSecret');

/* ---------- render ---------- */
function render() {
  const active = document.activeElement;
  const focusId = active && active.id ? active.id : null;

  titleEl.textContent = TITLES[app.tab] || '우리집 가계부';
  demoTag.hidden = !app.meta.demo;
  btnSecret.classList.toggle('is-on', !!app.secretActive);
  btnSecret.setAttribute('aria-pressed', app.secretActive ? 'true' : 'false');
  [...tabbar.querySelectorAll('[data-tab]')].forEach((b) => {
    const on = b.dataset.tab === app.tab;
    b.classList.toggle('is-active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });

  if (!app.rows.length) {
    tabbar.hidden = true;
    viewEl.innerHTML = onboardingView();
    return;
  }
  tabbar.hidden = false;

  if (app.tab === 'home') {
    viewEl.innerHTML = homeView(app);
    requestAnimationFrame(() => {
      const sc = document.querySelector('.chart__scroll');
      if (sc) sc.scrollLeft = sc.scrollWidth;
    });
  }
  else if (app.tab === 'pattern') viewEl.innerHTML = patternView(app);
  else if (app.tab === 'diagnosis') viewEl.innerHTML = diagnosisView(app);
  else viewEl.innerHTML = listView(app);

  if (focusId) {
    const el = document.getElementById(focusId);
    if (el && typeof el.focus === 'function') {
      el.focus({ preventScroll: true });
      if (el.setSelectionRange && el.type === 'search') {
        const v = el.value;
        el.setSelectionRange(v.length, v.length);
      }
    }
  }
}

function privacyNote() {
  if (app.syncUrl) {
    return '<b>기록은 이 기기와 연결된 링크에만 있어요.</b> 연결된 링크를 아는 사람은 같은 가계부를 볼 수 있으니 링크를 잘 보관해 주세요.';
  }
  return '<b>기록은 이 기기 안에만 저장돼요.</b> 서버로 보내지 않고, 앱에는 어떤 개인 기록도 들어 있지 않아요. 백업 파일은 직접 내려받아 보관하세요.';
}

function onboardingView() {
  return `
  <div class="onb">
    <div class="onb__hero">
      <div class="onb__mark" aria-hidden="true">
        <svg viewBox="0 0 40 40" fill="none"><rect x="6" y="8" width="28" height="24" rx="7" fill="#fff"/><rect x="13" y="22" width="4" height="6" rx="2" fill="#3182F6"/><rect x="19" y="18" width="4" height="10" rx="2" fill="#3182F6"/><rect x="25" y="14" width="4" height="14" rx="2" fill="#3182F6"/></svg>
      </div>
      <h2 class="onb__title">우리집 가계부</h2>
      <p class="onb__desc">부부 가계부 CSV를 그대로 올리면<br>생활비 구성과 소비 습관을 한눈에 정리해 드려요.</p>
      <div class="onb__cta">
        <button type="button" class="btn btn--primary" data-action="import-csv">CSV / 백업 파일 불러오기</button>
        <button type="button" class="btn btn--soft" data-action="demo">샘플로 먼저 둘러보기</button>
      </div>
    </div>
    <div class="onb__pillars">
      <div class="pillar"><span class="pillar__ic">1</span><div><b>경상 생활비와 큰 지출을 나눠서</b><p>매달 나가는 돈과 한 번에 쓴 돈을 자동으로 구분해요.</p></div></div>
      <div class="pillar"><span class="pillar__ic">2</span><div><b>우리 집 소비를 국가 통계와 비교</b><p>4인 가구 평균과 항목별로 나란히 놓고 봐요.</p></div></div>
      <div class="pillar"><span class="pillar__ic">3</span><div><b>달마다 남는 돈을 한눈에</b><p>그 달 소득을 넣으면 실제 지출을 빼서 남는 돈을 바로 보여 줘요.</p></div></div>
    </div>
    <p class="privacy-note">${privacyNote()}</p>
  </div>`;
}

/* ---------- toast / modal / sheet ---------- */
let toastTimer = null;
function toast(msg, kind = '') {
  toastEl.textContent = msg;
  toastEl.className = 'toast is-on ' + (kind ? 'toast--' + kind : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, 2600);
}

function closeOverlay() {
  overlay.innerHTML = '';
  document.body.classList.remove('is-locked');
}

function openSheet() {
  if (!app.rows.length && !app.syncUrl) { $('#csvInput').click(); return; }
  const syncBlock = app.syncUrl ? `
        <div class="divider"></div>
        <p class="sheet__note">연결됨 · 다른 기기에서도 같은 기록을 봐요</p>
        <button type="button" class="sheet__item" data-action="copy-link"><span class="ic">⧉</span><div><b>이 페이지 링크 복사</b><span>다른 기기에서 열면 자동으로 연결돼요</span></div></button>
        <button type="button" class="sheet__item" data-action="sync-now"><span class="ic">↻</span><div><b>지금 동기화</b><span>연결된 링크의 새 기록을 받아와요</span></div></button>
        <button type="button" class="sheet__item sheet__item--danger" data-action="unlink"><span class="ic">−</span><div><b>연결 해제</b><span>이 기기만 따로 쓰기</span></div></button>` : '';
  overlay.innerHTML = `
    <div class="dim" data-close="1">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="데이터 관리">
        <div class="sheet__grip"></div>
        <div class="sheet__title">데이터</div>
        <button type="button" class="sheet__item" data-action="import-csv"><span class="ic">↑</span><div><b>CSV 불러오기</b><span>가계부에서 내보낸 파일 여러 개를 한 번에</span></div></button>
        <button type="button" class="sheet__item" data-action="import-json"><span class="ic">↺</span><div><b>백업 복원</b><span>JSON 백업 파일로 되돌리기</span></div></button>
        <button type="button" class="sheet__item" data-action="export-json"><span class="ic">↓</span><div><b>백업 내보내기</b><span>전체 기록을 JSON 한 파일로</span></div></button>${syncBlock}
        <button type="button" class="sheet__item sheet__item--danger" data-action="clear"><span class="ic">×</span><div><b>전체 삭제</b><span>이 기기의 기록을 모두 지워요</span></div></button>
        <button type="button" class="sheet__cancel" data-close="1">닫기</button>
      </div>
    </div>`;
  document.body.classList.add('is-locked');
}

/* ---------- 잠금 항목 (비밀지출) ----------
   이 기기 localStorage에만 둔다. 백업 파일·연결 링크(#s=)·동기화에는 담지 않는다. */
function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function secretCategories() {
  const counts = new Map();
  for (const r of (app.baseRows || [])) counts.set(r.category, (counts.get(r.category) || 0) + 1);
  for (const r of app.secretRows) if (!counts.has(r.category)) counts.set(r.category, 0);
  const cats = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  for (const extra of ['식비', '카페', '생필품', '교통', '쇼핑', '취미', '기타']) {
    if (!cats.includes(extra)) cats.push(extra);
  }
  return cats;
}

function openSecretSheet(prefill) {
  const on = !!app.secretActive;
  const rows = app.secretRows.slice().sort((a, b) => (a.date === b.date ? 0 : (a.date < b.date ? 1 : -1)));
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const cats = secretCategories();
  const date = (prefill && prefill.date) || todayISO();
  const cat = (prefill && prefill.cat) || (cats.includes('식비') ? '식비' : cats[0]);
  const amount = (prefill && prefill.amount) || '';
  const memo = (prefill && prefill.memo) || '';
  const sheetOn = !!app.secretSheetUrl;
  const busy = !!app.secretSheetBusy;
  const sheetBlock = `
        <div class="secret-sync${sheetOn ? ' is-on' : ''}${app.secretSheetState === 'error' ? ' is-err' : ''}">
          <div class="secret-sync__head">
            <span class="secret-sync__dot" aria-hidden="true"></span>
            <b>잠금 시트</b>
            <span class="secret-sync__state">${esc(secretSheetStatus())}</span>
          </div>
          ${sheetOn ? `
          <div class="secret-sync__acts">
            <button type="button" class="secret-sync__btn" data-act="secret-link">잠금 전용 링크 복사</button>
            <button type="button" class="secret-sync__btn" data-act="secret-sync"${busy ? ' disabled' : ''}>${busy ? '확인 중…' : '지금 동기화'}</button>
            <button type="button" class="secret-sync__btn secret-sync__btn--quiet" data-act="secret-unlink">연결 해제</button>
          </div>` : `
          <p class="secret-sync__hint">앱을 지우거나 기기를 바꿔도 남도록, 나만 보는 비공개 시트에 한 번 연결해 두세요.</p>
          <div class="secret-sync__form">
            <input id="secSheetUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(secretSheetInput)}" aria-label="잠금 시트 주소">
            <button type="button" class="secret-sync__connect" data-act="secret-connect">연결</button>
          </div>`}
        </div>`;

  overlay.innerHTML = `
    <div class="dim" data-close="1">
      <div class="sheet sheet--tall" role="dialog" aria-modal="true" aria-label="잠금 항목">
        <div class="sheet__grip"></div>
        <div class="sheet__title">잠금 항목</div>
        <p class="sheet__sub">${sheetOn ? '이 기기와 내 비공개 잠금 시트에만 있어요.' : '이 기기에만 저장되고,'} 공동 가계부 링크·백업 파일에는 담기지 않아요.</p>

        <div class="secret-toggle">
          <div>
            <b>포함해서 보기</b>
            <span>켜면 홈·패턴·진단·내역 합계에 잠금 항목이 더해져요</span>
          </div>
          <button type="button" class="switch ${on ? 'is-on' : ''}" data-act="secret-toggle" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="잠금 항목 포함해서 보기"></button>
        </div>

        <div class="secret-form">
          <div class="fs"><label for="secDate">날짜</label><input id="secDate" type="date" value="${esc(date)}" aria-label="날짜"></div>
          <div class="fs"><label for="secAmount">금액 (원)</label><input id="secAmount" type="number" inputmode="numeric" min="0" step="100" value="${esc(String(amount))}" placeholder="0" aria-label="금액 (원)"></div>
          <div class="fs"><label for="secCat">분류</label><select id="secCat" aria-label="분류">${cats.map((c) => `<option value="${esc(c)}" ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div class="fs"><label for="secMemo">메모</label><input id="secMemo" type="text" maxlength="40" value="${esc(String(memo))}" placeholder="선택" aria-label="메모"></div>
          <div class="fs fs--full"><button type="button" class="secret-add" data-act="secret-add">추가</button></div>
        </div>

        <div class="secret-sum"><b>기록 ${rows.length}건</b><span class="n">${won(total)}</span></div>
        ${rows.length ? `<div class="secret-list">${rows.map((r) => `
          <div class="secret-row">
            <span class="d">${esc(r.date.slice(2).replace(/-/g, '.'))}</span>
            <div class="t"><b>${esc(r.memo || r.category)}</b><span>${esc(r.category)}</span></div>
            <span class="a">${won(r.amount)}</span>
            <button type="button" class="x" data-act="secret-del" data-id="${esc(r.id)}" aria-label="${esc(r.date)} ${esc(r.category)} 삭제">×</button>
          </div>`).join('')}</div>` : ''}
        ${rows.length ? '' : '<p class="secret-empty">아직 담은 항목이 없어요. 위에서 날짜와 금액을 넣고 추가해 보세요.</p>'}
        ${rows.length ? '<button type="button" class="secret-clear" data-act="secret-clear">잠금 항목 모두 지우기</button>' : ''}
        ${sheetBlock}
        <button type="button" class="sheet__cancel" data-close="1">닫기</button>
      </div>
    </div>`;
  document.body.classList.add('is-locked');
}

function addSecretRow() {
  const dateEl = $('#secDate');
  const amountEl = $('#secAmount');
  const catEl = $('#secCat');
  const memoEl = $('#secMemo');
  const date = dateEl ? String(dateEl.value || '') : '';
  if (date.length !== 10 || !isMonth(date.slice(0, 7))) { toast('날짜를 골라 주세요', 'err'); return; }
  const amount = Math.round(Number(amountEl ? amountEl.value : NaN));
  if (!isFinite(amount) || amount <= 0) {
    toast('금액을 넣어 주세요', 'err');
    if (amountEl) amountEl.focus({ preventScroll: true });
    return;
  }
  const category = (catEl && catEl.value) || '기타';
  const memo = String((memoEl && memoEl.value) || '').trim().slice(0, 40);
  const stamp = new Date().toISOString();
  app.secretRows = app.secretRows.concat([{
    id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    date, amount, category, memo, subject: '', writer: '', secret: true,
    createdAt: stamp, updatedAt: stamp,
  }]);
  saveSecretRows();
  applySecretRows();
  render();
  scheduleSecretPush();
  openSecretSheet({ date, cat: category });
  toast('잠금 항목에 담았어요', 'ok');
}

function openModal({ title, body, confirmText, danger, onConfirm }) {
  overlay.innerHTML = `
    <div class="dim" data-close="1">
      <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal__title">${esc(title)}</div>
        <p class="modal__body">${body}</p>
        <div class="modal__actions">
          <button type="button" class="btn btn--soft" data-close="1">취소</button>
          <button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" id="modalConfirm">${esc(confirmText || '확인')}</button>
        </div>
      </div>
    </div>`;
  document.body.classList.add('is-locked');
  const btn = $('#modalConfirm');
  if (btn) btn.onclick = () => { closeOverlay(); onConfirm && onConfirm(); };
}

/* ---------- 동기화 ---------- */
function renderLoading() {
  titleEl.textContent = TITLES.home;
  tabbar.hidden = true;
  viewEl.innerHTML = `
  <div class="onb">
    <div class="onb__hero">
      <h2 class="onb__title">기록을 받아오는 중</h2>
      <p class="onb__desc">연결된 링크에서 가계부를 불러오고 있어요.</p>
    </div>
  </div>`;
}

/** 연결된 링크에서 기록을 받아 합친다. quiet면 화면·토스트는 부르는 쪽이 다룬다. */
async function runSync(opts = {}) {
  if (!app.syncUrl) return null;
  app.syncError = null;
  try {
    if (app.meta.demo) {
      await clearTx();
      app.baseRows = [];
      applySecretRows();
      await setMeta({ demo: false });
      app.meta.demo = false;
    }
    const r = await pullSync(app.syncUrl);
    app.syncOk = true;
    app.syncStats = r;
    app.syncAt = new Date().toISOString();
    if (r.income && Object.keys(r.income).length) mergeIncome(r.income);
    if (r.added > 0) {
      app.baseRows = await loadAll();
      applySecretRows();
      app.list.limit = 100;
      app.tab = 'home';
    }
    if (!opts.quiet) {
      render();
      if (r.added > 0) toast(`동기화 완료 · ${KRW.format(app.baseRows.length)}건`, 'ok');
      else if (r.error) toast(r.error, '');
      else toast('이미 최신 기록이에요', 'ok');
    }
    return r;
  } catch (e) {
    app.syncOk = false;
    app.syncError = (e && e.message) ? e.message : '연결에 실패했어요';
    if (!opts.quiet) { render(); toast(app.syncError, 'err'); }
    return null;
  }
}

/** 새 기록을 불러온 뒤 연결된 링크로도 보낸다.
 *  받아오기에 성공한 상태에서만 보낸다 — 다른 기기 기록을 지우지 않기 위해서. */
async function pushToSync() {
  if (!app.syncUrl || !app.syncOk || !app.baseRows.length) return;
  try {
    // 잠금 항목은 링크로 보내지 않는다 — 평소 기록만 보낸다.
    const r = await pushSync(app.syncUrl, app.baseRows, app.monthlyIncome);
    if (r.ok) app.syncAt = new Date().toISOString();
  } catch (e) {
    app.syncError = (e && e.message) ? e.message : '보내지 못했어요';
  }
}

async function copySyncLink() {
  if (!app.syncUrl) return;
  const ok = await copyText(buildSyncLink(app.syncUrl));
  toast(ok ? '이 페이지 링크를 복사했어요' : '링크를 복사하지 못했어요', ok ? 'ok' : 'err');
}

function confirmUnlink() {
  openModal({
    title: '연결을 해제할까요?',
    body: '이 기기에 저장된 기록은 그대로 남고, 다른 기기와 자동으로 맞추는 것만 멈춰요.',
    confirmText: '연결 해제',
    danger: true,
    onConfirm: () => {
      clearSyncUrl();
      app.syncUrl = null;
      app.syncOk = false;
      app.syncStats = null;
      render();
      toast('연결을 해제했어요');
    },
  });
}

/* ---------- 잠금 시트(#l=) — 공동 링크·백업과 완전히 따로 ---------- */

function timeLabel(iso) {
  try {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch (e) { return ''; }
}

function secretSheetStatus() {
  if (!app.secretSheetUrl) return '연결 안 됨';
  if (app.secretSheetBusy) return '확인 중…';
  if (app.secretSheetState === 'error') return '연결을 확인해 주세요';
  if (app.secretSheetAt) return '잠금 시트 연결됨 · ' + timeLabel(app.secretSheetAt);
  return '잠금 시트 연결됨';
}

/** 잠금 항목 시트를 그리는 동안 입력하던 값을 잊지 않는다 */
function secretForm() {
  return {
    date: $('#secDate') ? $('#secDate').value : '',
    cat: $('#secCat') ? $('#secCat').value : '',
    amount: $('#secAmount') ? $('#secAmount').value : '',
    memo: $('#secMemo') ? $('#secMemo').value : '',
  };
}

/** 시트와 이 기기의 잠금 항목을 id 기준으로 합친다. 기기 기록은 지우거나 덮지 않는다. */
async function runSecretSync(opts = {}) {
  const url = app.secretSheetUrl;
  if (!url) return null;
  const back = !opts.quiet ? secretForm() : null;
  app.secretSheetBusy = true;
  try {
    const remote = await pullSecretSheet(url);
    const merged = mergeSecretRows(app.secretRows, remote.rows);
    app.secretRows = merged.rows;
    saveSecretRows();
    applySecretRows();
    app.secretSheetState = 'on';
    app.secretSheetMsg = '';
    app.secretSheetAt = new Date().toISOString();
    /* 시트에 없던 기기 기록이 있으면 시트로도 보낸다 */
    if (merged.rows.length !== remote.rows.length) {
      try { await pushSecretSheet(url, app.secretRows); } catch (e) {}
    }
    app.secretSheetBusy = false;
    if (!opts.quiet) {
      render();
      openSecretSheet(back);
      const added = merged.addedFromSheet;
      toast(added > 0 ? `잠금 시트에서 ${added}건을 불러왔어요` : '잠금 시트와 맞췄어요', 'ok');
    }
    return { added: merged.addedFromSheet, count: merged.rows.length };
  } catch (e) {
    app.secretSheetState = 'error';
    app.secretSheetMsg = (e && e.message) ? e.message : '연결하지 못했어요';
    app.secretSheetBusy = false;
    if (!opts.quiet) {
      render();
      openSecretSheet(back);
      toast(app.secretSheetMsg, 'err');
    }
    return null;
  } finally {
    app.secretSheetBusy = false;
  }
}

/** 잠금 항목이 바뀌면 시트로도 보낸다 — 잠갔다 풀었다 반복하지 않게 잠시 모아서 */
function scheduleSecretPush(opts = {}) {
  if (!app.secretSheetUrl) return;
  clearTimeout(secretPushTimer);
  const url = app.secretSheetUrl;
  secretPushTimer = setTimeout(() => {
    pushSecretSheet(url, app.secretRows, opts).then(() => {
      app.secretSheetState = 'on';
      app.secretSheetMsg = '';
      app.secretSheetAt = new Date().toISOString();
    }).catch((e) => {
      app.secretSheetState = 'error';
      app.secretSheetMsg = (e && e.message) ? e.message : '시트에 보내지 못했어요';
    });
  }, 700);
}

function connectSecretSheet() {
  const el = $('#secSheetUrl');
  const raw = String(el ? el.value : secretSheetInput || '').trim();
  secretSheetInput = raw;
  if (!raw) { toast('잠금 시트 주소를 붙여넣어 주세요', 'err'); return; }
  const url = normalizeSecretSheetUrl(raw);
  if (!url) { toast('주소를 확인해 주세요 (…/exec 로 끝나는 주소)', 'err'); return; }
  setSecretSheetUrl(url);
  app.secretSheetUrl = url;
  app.secretSheetState = 'on';
  app.secretSheetMsg = '';
  secretSheetInput = '';
  toast('잠금 시트에 연결하는 중…');
  runSecretSync();
}

async function copySecretLink() {
  if (!app.secretSheetUrl) { toast('먼저 잠금 시트를 연결해 주세요', 'err'); return; }
  const ok = await copyText(buildSecretSheetLink(app.secretSheetUrl));
  toast(ok ? '잠금 전용 링크를 복사했어요' : '링크를 복사하지 못했어요', ok ? 'ok' : 'err');
}

function confirmSecretUnlink() {
  openModal({
    title: '잠금 시트 연결을 해제할까요?',
    body: '시트에 보관된 잠금 항목은 그대로 남고, 이 기기에서 자동으로 주고받는 것만 멈춰요.',
    confirmText: '연결 해제',
    danger: true,
    onConfirm: () => {
      clearSecretSheetUrl();
      app.secretSheetUrl = null;
      app.secretSheetState = 'off';
      app.secretSheetAt = null;
      app.secretSheetMsg = '';
      render();
      openSecretSheet(secretForm());
      toast('잠금 시트 연결을 해제했어요');
    },
  });
}

function confirmSecretClear() {
  if (!app.secretRows.length) return;
  openModal({
    title: '잠금 항목을 모두 지울까요?',
    body: app.secretSheetUrl
      ? '이 기기와 잠금 시트에서 모두 지워져요. 되돌릴 수 없어요.'
      : '이 기기의 잠금 항목이 모두 지워져요. 되돌릴 수 없어요.',
    confirmText: '모두 지우기',
    danger: true,
    onConfirm: () => {
      app.secretRows = [];
      saveSecretRows();
      applySecretRows();
      render();
      if (app.secretSheetUrl) scheduleSecretPush({ forceEmpty: true });
      openSecretSheet(secretForm());
      toast('잠금 항목을 모두 지웠어요');
    },
  });
}

/* ---------- import / export ---------- */
function isJsonFile(file) {
  return /\.json$/i.test(file.name) || file.type === 'application/json';
}

async function readFileText(file) {
  if (file.text) return file.text();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(fr.error);
    fr.readAsText(file, 'utf-8');
  });
}

async function prepareImport() {
  if (app.meta.demo) {
    await clearTx();
    app.baseRows = [];
    applySecretRows();
    await setMeta({ demo: false });
    app.meta.demo = false;
  }
}

async function importFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const all = [];
  let income = {};
  let skipped = 0;
  let jsonError = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    try {
      const text = await readFileText(f);
      const res = isJsonFile(f) ? parseBackup(text) : parseCsv(text);
      if (isJsonFile(f) && res.error && !res.rows.length) jsonError = res.error;
      if (res.monthlyIncome) income = { ...income, ...res.monthlyIncome };
      const src = `${i}:${f.name}`;
      for (const r of res.rows) { r._src = src; all.push(r); }
      skipped += res.skipped || 0;
    } catch (e) {
      toast(`${f.name} 파일을 읽지 못했어요`, 'err');
    }
  }

  if (!all.length) {
    toast(jsonError || '불러올 기록을 찾지 못했어요. 파일 형식을 확인해 주세요.', 'err');
    return;
  }

  await prepareImport();
  const res = await mergeRows(all);
  app.baseRows = await loadAll();
  applySecretRows();
  await setMeta({ demo: false });
  app.meta.demo = false;
  mergeIncome(income);
  app.list.limit = 100;
  app.tab = 'home';
  app.incomeMonth = dataBounds(app.rows).max || null;
  render();

  const parts = [`새로 ${res.added.toLocaleString('ko-KR')}건을 담았어요`];
  if (res.dup) parts.push(`이미 있던 ${res.dup.toLocaleString('ko-KR')}건은 건너뛰었어요`);
  if (res.fixed) parts.push(`입금 ${res.fixed.toLocaleString('ko-KR')}건은 지출에서 수입으로 바로잡았어요`);
  if (skipped) parts.push(`읽지 못한 줄 ${skipped}개`);
  toast(parts.join(' · '), 'ok');
  pushToSync();
}

async function exportBackup() {
  if (!app.baseRows.length) { toast('내보낼 기록이 없어요', 'err'); return; }
  // 백업 파일에도 잠금 항목은 담지 않는다.
  const backup = buildBackup(app.baseRows, { monthlyIncome: app.monthlyIncome });
  const name = backup.period.from && backup.period.to
    ? `buboo-backup-${backup.period.from.replace('-', '')}-${backup.period.to.replace('-', '')}.json`
    : 'buboo-backup.json';
  download(name, JSON.stringify(backup, null, 1));
  const now = new Date().toISOString();
  await setMeta({ lastExportAt: now });
  app.meta.lastExportAt = now;
  toast(`${backup.count.toLocaleString('ko-KR')}건을 ${name}로 저장했어요`, 'ok');
  if (app.tab === 'list') render();
}

function confirmClear() {
  openModal({
    title: '전체 삭제할까요?',
    body: '이 기기에 저장된 기록이 모두 지워져요. 되돌리려면 백업 파일이 필요해요.',
    confirmText: '삭제',
    danger: true,
    onConfirm: async () => {
      await clearTx();
      app.baseRows = [];
      applySecretRows();
      await setMeta({ demo: false });
      app.meta.demo = false;
      app.list = defaultListState();
      app.incomeMonth = null;
      render();
      toast('기록을 모두 지웠어요');
    },
  });
}

async function loadDemo() {
  const start = async () => {
    await clearTx();
    const rows = buildDemoRows();
    await mergeRows(rows);
    app.baseRows = await loadAll();
    applySecretRows();
    await setMeta({ demo: true });
    app.meta.demo = true;
    app.tab = 'home';
    app.period = 'ALL';
    app.incomeMonth = dataBounds(app.rows).max || null;
    render();
    toast('샘플 데이터로 둘러보는 중이에요');
  };
  if (app.baseRows.length && !app.meta.demo) {
    openModal({
      title: '샘플로 바꿀까요?',
      body: '지금 불러온 기록은 지워지고 샘플이 들어가요. 필요하면 먼저 백업을 내려받아 주세요.',
      confirmText: '샘플 보기',
      onConfirm: start,
    });
  } else {
    await start();
  }
}

/* ---------- interactions ---------- */
function setTab(tab) {
  if (app.tab === tab) return;
  app.tab = tab;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

/** 홈·패턴의 '이 내역 보기 →' — 해당 월/카테고리 필터가 걸린 내역 탭으로 바로 간다 */
function drillDown(ds) {
  if (ds.drill === 'month') {
    app.list = { ...defaultListState(), month: ds.month || '', sort: 'date' };
  } else if (ds.drill === 'cat') {
    const next = { ...defaultListState(), sort: 'date' };
    next.period = app.period || 'ALL';
    next.custom = app.custom ? { ...app.custom } : null;
    if (ds.mode === 'clean') next.group = ds.catname || '';
    else next.category = ds.catname || '';
    app.list = next;
  } else {
    return;
  }
  app.tab = 'list';
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

const persistMeta = debounce(() => {
  setMeta({
    period: app.period,
    threshold: app.threshold,
    custom: app.custom,
  });
  writeJson(LS_RANGE, app.custom);
}, 400);

document.addEventListener('click', (e) => {
  const closeEl = e.target.closest('[data-close]');
  if (closeEl && !e.target.closest('[data-action]')) {
    // 바깥 어두운 배경이나 닫기 버튼만 닫는다. 시트 안의 입력칸·스위치를 눌렀다고 닫히면 안 된다.
    const inside = e.target.closest('.sheet, .modal');
    const hitDim = closeEl.classList.contains('dim') && e.target === closeEl;
    const hitExplicit = !!e.target.closest('[data-close]:not(.dim)');
    if (hitDim || hitExplicit || !inside) { closeOverlay(); return; }
  }

  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) { setTab(tabBtn.dataset.tab); return; }

  // '이 내역 보기' 드릴다운 — data-month보다 먼저 본다(막대 선택과 겹치지 않게)
  const drillEl = e.target.closest('[data-drill]');
  if (drillEl) { drillDown(drillEl.dataset); return; }

  const periodBtn = e.target.closest('[data-period]');
  if (periodBtn) {
    const id = periodBtn.dataset.period;
    if (id === 'CUSTOM') {
      app.custom = normalizeCustomRange(app.custom, dataBounds(app.rows));
      writeJson(LS_RANGE, app.custom);
    }
    app.period = id;
    app.chartMonth = null;
    render();
    persistMeta();
    return;
  }

  const sortBtn = e.target.closest('[data-sort]');
  if (sortBtn) {
    app.list.sort = sortBtn.dataset.sort;
    app.list.limit = 100;
    render();
    return;
  }

  // 내역 기간 칩 — 고르면 월별 선택은 '전체 월'로 돌아간다
  const listPeriodBtn = e.target.closest('[data-listperiod]');
  if (listPeriodBtn) {
    const id = listPeriodBtn.dataset.listperiod;
    if (id === 'CUSTOM') app.list.custom = normalizeCustomRange(app.list.custom, dataBounds(app.rows));
    app.list.period = id;
    app.list.month = '';
    app.list.limit = 100;
    render();
    return;
  }

  // 반복 지출 정렬 기준
  const recSortBtn = e.target.closest('[data-recsort]');
  if (recSortBtn) {
    app.recSort = recSortBtn.dataset.recsort;
    render();
    return;
  }

  const catBtn = e.target.closest('[data-cat]');
  if (catBtn) {
    const name = catBtn.dataset.cat;
    app.openCat = app.openCat === name ? null : name;
    render();
    return;
  }

  const benchBtn = e.target.closest('[data-bench]');
  if (benchBtn) {
    app.bench = benchBtn.dataset.bench === 'preschool' ? 'preschool' : 'all4';
    if (app.bench !== 'preschool') app.benchEdit = false;   // 4인 전체 평균은 공식 통계라 수정 모드를 열지 않는다
    writeChoice(LS_BENCH, app.bench);
    render();
    return;
  }

  const catModeBtn = e.target.closest('[data-catmode]');
  if (catModeBtn) {
    app.catMode = catModeBtn.dataset.catmode === 'clean' ? 'clean' : 'raw';
    writeChoice(LS_CAT, app.catMode);
    app.openCat = null;
    app.openRec = null;
    render();
    return;
  }

  const monthBtn = e.target.closest('[data-month]');
  if (monthBtn) {
    app.chartMonth = monthBtn.dataset.month;
    render();
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if (actionEl) {
    const a = actionEl.dataset.action;
    closeOverlay();
    if (a === 'import-csv') $('#csvInput').click();
    else if (a === 'import-json') $('#jsonInput').click();
    else if (a === 'export-json') exportBackup();
    else if (a === 'clear') confirmClear();
    else if (a === 'demo') loadDemo();
    else if (a === 'sheet') openSheet();
    else if (a === 'secret') openSecretSheet();
    else if (a === 'copy-link') copySyncLink();
    else if (a === 'sync-now') runSync();
    else if (a === 'unlink') confirmUnlink();
    return;
  }

  const actEl = e.target.closest('[data-act]');
  if (actEl) {
    const a = actEl.dataset.act;
    if (a === 'thr-toggle') { app.thrOpen = !app.thrOpen; render(); }
    else if (a === 'rec-more') { app.recOpen = !app.recOpen; render(); }
    else if (a === 'rec-item') {
      const key = actEl.dataset.reckey;
      app.openRec = app.openRec === key ? null : key;
      render();
    }
    else if (a === 'bench-edit') {
      if (app.bench !== 'preschool') return;
      app.benchEdit = !app.benchEdit;
      render();
      if (!app.benchEdit && app.benchCustom && Object.keys(app.benchCustom).length) toast('기준을 저장했어요', 'ok');
    }
    else if (a === 'bench-edit-row') {
      if (app.bench !== 'preschool') return;
      app.benchEdit = true;
      render();
      const el = document.getElementById('bench-std-' + actEl.dataset.benchid);
      if (el) {
        el.focus({ preventScroll: true });
        if (el.select) el.select();
      }
    }
    else if (a === 'bench-reset') {
      resetBench(app.bench === 'preschool' ? 'preschool' : 'all4');
      render();
      toast('기본 기준으로 되돌렸어요');
    }
    else if (a === 'bench-reset-item') {
      resetBench(app.bench === 'preschool' ? 'preschool' : 'all4', actEl.dataset.benchid);
      render();
    }
    else if (a === 'cat-more') { app.catAll = !app.catAll; render(); }
    else if (a === 'varonly-toggle') {
      app.varOnly = app.varOnly === false;   // 기본은 켜짐(변동비만)
      writeChoice(LS_VARONLY, app.varOnly ? 'on' : 'off');
      render();
    }
    else if (a === 'secret-toggle') {
      app.secretActive = !app.secretActive;
      writeSecretActive(app.secretActive);
      applySecretRows();
      render();
      openSecretSheet({ date: $('#secDate') ? $('#secDate').value : '', cat: $('#secCat') ? $('#secCat').value : '', amount: $('#secAmount') ? $('#secAmount').value : '', memo: $('#secMemo') ? $('#secMemo').value : '' });
      toast(app.secretActive ? '잠금 항목을 포함했어요' : '잠금 항목을 뺐어요', 'ok');
    }
    else if (a === 'secret-add') addSecretRow();
    else if (a === 'secret-del') {
      const id = actEl.dataset.id;
      app.secretRows = app.secretRows.filter((r) => r.id !== id);
      saveSecretRows();
      applySecretRows();
      render();
      /* 마지막 한 건을 지우면 시트도 빈 상태가 되도록 한다(사용자가 직접 지운 경우만) */
      scheduleSecretPush({ forceEmpty: app.secretRows.length === 0 });
      openSecretSheet({ date: $('#secDate') ? $('#secDate').value : '', cat: $('#secCat') ? $('#secCat').value : '' });
      toast('잠금 항목에서 지웠어요');
    }
    else if (a === 'secret-connect') connectSecretSheet();
    else if (a === 'secret-link') copySecretLink();
    else if (a === 'secret-sync') runSecretSync();
    else if (a === 'secret-unlink') confirmSecretUnlink();
    else if (a === 'secret-clear') confirmSecretClear();
    else if (a === 'mi-prev' || a === 'mi-next') {
      const mb = monthlyBalance(app.rows, app.monthlyIncome, app.incomeMonth);
      const i = mb.months.indexOf(mb.month);
      const target = a === 'mi-prev' ? mb.months[i + 1] : mb.months[i - 1];
      if (target) { app.incomeMonth = target; render(); }
    }
    else if (a === 'mi-pick') {
      const m = actEl.dataset.month;
      if (m) { app.incomeMonth = m; render(); }
    }
    else if (a === 'list-more') {
      app.list.limit += 200;
      const body = $('#listBody');
      if (body) body.innerHTML = listBody(app);
    } else if (a === 'filter-reset') {
      app.list = { ...defaultListState(), sort: app.list.sort };
      render();
    }
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'secSheetUrl') { secretSheetInput = t.value; return; }
  if (t.matches('[data-act="threshold"]')) {
    app.threshold = Number(t.value);
    const panelValue = document.querySelector('.thr-panel__value b');
    if (panelValue) panelValue.textContent = `${won(app.threshold)} 이상`;
    const chip = document.querySelector('[data-act="thr-toggle"]');
    if (chip) chip.textContent = `특별비 기준 ${man(app.threshold)}↑`;
    return;
  }
  if (t.matches('[data-search]')) {
    app.list.q = t.value;
    app.list.limit = 100;
    const body = $('#listBody');
    if (body) body.innerHTML = listBody(app);
    const writerEl = $('#writerCardBody');
    if (writerEl) writerEl.innerHTML = writerCardBody(app);
    const resetBtn = $('#btnFilterReset');
    if (resetBtn) resetBtn.hidden = !hasListFilter(app.list);
    return;
  }
  if (t.matches('[data-range]')) {
    applyRange(t.dataset.range === 'to' ? 'to' : 'from', t.value, false);
    return;
  }
  if (t.matches('[data-listrange]')) {
    applyListRange(t.dataset.listrange === 'to' ? 'to' : 'from', t.value);
    return;
  }
  if (t.matches('[data-mi-income]')) {
    const raw = String(t.value == null ? '' : t.value).trim();
    const month = incomeMonthNow();
    if (!raw) { setIncome(month, null); renderDebounced(); pushSyncDebounced(); return; }
    const v = Number(raw.replace(',', '.'));
    if (!isFinite(v) || v < 0) return;
    setIncome(month, Math.round(v * 100) / 100);
    renderDebounced();
    pushSyncDebounced();
    return;
  }
  if (t.matches('[data-benchstd]')) {
    if (app.bench !== 'preschool') return;
    const raw = String(t.value == null ? '' : t.value).trim();
    if (!raw) return;
    const v = Number(raw.replace(',', '.'));
    if (!isFinite(v) || v < 0) return;
    setBenchValue(app.bench === 'preschool' ? 'preschool' : 'all4', t.dataset.benchstd, v);
    renderDebounced();
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.matches('[data-act="threshold"]')) {
    app.threshold = Number(t.value);
    persistMeta();
    render();
    return;
  }
  if (t.matches('[data-range]')) {
    applyRange(t.dataset.range === 'to' ? 'to' : 'from', t.value, true);
    return;
  }
  if (t.matches('[data-listrange]')) {
    applyListRange(t.dataset.listrange === 'to' ? 'to' : 'from', t.value);
    return;
  }
  if (t.matches('[data-mi-month]')) {
    if (isMonth(t.value)) { app.incomeMonth = t.value; render(); }
    return;
  }
  if (t.matches('[data-filter]')) {
    const key = t.dataset.filter;
    app.list[key] = t.value;
    if (key === 'month') {
      // 달을 고르면 기간 칩은 꺼지고, '전체 월'로 돌리면 기간은 전체로 돌아간다
      if (t.value) app.list.period = '';
      else if (!app.list.period) app.list.period = 'ALL';
    }
    app.list.limit = 100;
    render();
  }
});

const renderDebounced = debounce(() => render(), 350);
const pushSyncDebounced = debounce(() => pushToSync(), 1200);

$('#csvInput').addEventListener('change', (e) => {
  const files = e.target.files;
  if (files && files.length) importFiles(files);
  e.target.value = '';
});
$('#jsonInput').addEventListener('change', (e) => {
  const files = e.target.files;
  if (files && files.length) importFiles(files);
  e.target.value = '';
});

/* drag & drop */
let dragDepth = 0;
const dropOverlay = document.createElement('div');
dropOverlay.className = 'drop';
dropOverlay.hidden = true;
dropOverlay.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg><div>파일을 여기에 놓아 주세요</div><span>CSV 여러 개, 백업 JSON 모두 돼요</span>';
document.body.appendChild(dropOverlay);

document.addEventListener('dragenter', (e) => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  dragDepth++;
  dropOverlay.hidden = false;
});
document.addEventListener('dragover', (e) => { e.preventDefault(); });
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropOverlay.hidden = true;
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  if (e.dataTransfer?.files?.length) importFiles(e.dataTransfer.files);
});

/* ---------- boot ---------- */
async function boot() {
  const [rows, meta] = await Promise.all([loadAll(), getMeta()]);
  app.baseRows = rows;
  applySecretRows();
  app.meta = meta || {};
  if (meta?.period) app.period = meta.period;
  if (meta?.threshold) app.threshold = meta.threshold;
  if (meta?.custom && isMonth(meta.custom.from) && isMonth(meta.custom.to)) app.custom = { from: meta.custom.from, to: meta.custom.to };

  // 기간 지정·월별 남는 돈은 기록 범위 안에서 시작한다
  const bounds = dataBounds(app.rows);
  app.custom = normalizeCustomRange(app.custom, bounds);
  app.incomeMonth = bounds.max || null;

  // 잠금 시트(#l=)를 먼저 읽어 주소창에서 지운다. 공동 링크(#s=)와는 따로 처리한다.
  const linkedSecretSheet = captureSecretSheetFromLocation();
  if (linkedSecretSheet) {
    app.secretSheetUrl = linkedSecretSheet;
    app.secretSheetState = 'on';
  }

  // #s= 링크로 들어왔거나 전에 연결한 적이 있으면, 첫 화면 전에 먼저 받아온다.
  const linked = captureFromLocation() || getSyncUrl();
  if (linked) {
    app.syncUrl = linked;
    if (!app.rows.length) renderLoading();
    await runSync({ quiet: true });
    const b = dataBounds(app.rows);
    app.custom = normalizeCustomRange(app.custom, b);
    app.incomeMonth = b.max || app.incomeMonth;
  }

  render();

  if (app.syncUrl) {
    if (app.syncStats && app.syncStats.added > 0) {
      toast(`동기화 완료 · ${KRW.format(app.baseRows.length)}건`, 'ok');
    } else if (app.syncError && !app.baseRows.length) {
      toast(app.syncError, 'err');
    }
  }

  // 잠금 시트에 연결돼 있으면 잠금 항목도 먼저 받아온다(공동 기록과 섞지 않는다).
  if (app.secretSheetUrl) {
    const r = await runSecretSync({ quiet: true });
    render();
    if (r && r.added > 0) toast(`잠금 시트에서 ${r.added}건을 불러왔어요`, 'ok');
    else if (!r && app.secretSheetState === 'error') toast(app.secretSheetMsg || '잠금 시트에 연결하지 못했어요', 'err');
  }

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    const reg = () => navigator.serviceWorker.register('./sw.js').catch(() => {});
    if (document.readyState === 'complete') reg();
    else window.addEventListener('load', reg);
  }
}

boot();

/* 앱을 켜 둔 채로 #s=·#l= 링크를 붙여 넣어도 바로 연결되게 */
window.addEventListener('hashchange', async () => {
  const sheet = captureSecretSheetFromLocation();
  if (sheet) {
    app.secretSheetUrl = sheet;
    app.secretSheetState = 'on';
    await runSecretSync();
  }
  const linked = captureFromLocation();
  if (!linked) return;
  app.syncUrl = linked;
  await runSync();
});

/* 테스트용 — Playwright에서 상태를 읽는다 */
window.__ledger = {
  state: app,
  benchCustom: () => JSON.parse(JSON.stringify(app.benchCustom || {})),
  secret: () => ({
    active: !!app.secretActive,
    count: app.secretRows.length,
    total: app.secretRows.reduce((s, r) => s + r.amount, 0),
    base: app.baseRows.length,
    visible: app.rows.length,
  }),
  income: () => JSON.parse(JSON.stringify(app.monthlyIncome || {})),
  custom: () => JSON.parse(JSON.stringify(app.custom || {})),
  range() {
    const b = dataBounds(app.rows);
    const mb = monthlyBalance(app.rows, app.monthlyIncome, incomeMonthNow());
    return { bounds: b, month: mb.month, income: mb.incomeMan, saved: mb.saved, spent: mb.spent, left: mb.left, months: mb.months.length };
  },
  sync: () => ({ url: app.syncUrl, ok: app.syncOk, error: app.syncError, at: app.syncAt, stats: app.syncStats }),
  secretSheet: () => ({
    connected: !!app.secretSheetUrl,
    state: app.secretSheetState,
    at: app.secretSheetAt,
    msg: app.secretSheetMsg,
    busy: !!app.secretSheetBusy,
    link: app.secretSheetUrl ? buildSecretSheetLink(app.secretSheetUrl) : null,
  }),
  rec: () => {
    const bounds = dataBounds(app.rows);
    const { from, to } = periodRange(app.period, bounds, app.custom);
    const recFrom = app.period === 'M1'
      ? (addMonths(to, -5) < bounds.min ? bounds.min : addMonths(to, -5))
      : from;
    return sortRecurring(recurringStats(filterRange(app.rows, recFrom, to), app.catMode === 'clean' ? 'clean' : 'raw'), app.recSort)
      .map((r) => ({ memo: r.memo, months: r.months, count: r.count, total: r.total, monthlyAvg: Math.round(r.monthlyAvg), last: r.last, children: r.children, childKind: r.childKind }));
  },
  layers: () => {
    const bounds = dataBounds(app.rows);
    const { from, to } = periodRange(app.period, bounds, app.custom);
    return layerStats(filterRange(app.rows, from, to), app.threshold);
  },
  bench: () => {
    const cmp = benchmarkCompare(app.rows, 12, app.bench === 'preschool' ? 'preschool' : 'all4', app.benchCustom);
    return { from: cmp.from, to: cmp.to, span: cmp.span, oursTotal: Math.round(cmp.oursTotal), stdTotal: cmp.stdTotal, excluded: Math.round(cmp.excludedMonthly), partial: cmp.partial, rows: cmp.rows.map((r) => ({ name: r.name, ours: Math.round(r.ours), std: r.std })) };
  },
  list: () => ({ ...app.list, shown: filterRows(app).length, sum: filterRows(app).reduce((s, r) => s + r.amount, 0) }),
  totals() {
    const total = app.rows.reduce((s, r) => s + r.amount, 0);
    const months = new Set(app.rows.map((r) => r.date.slice(0, 7)));
    return { rows: app.rows.length, total, months: months.size };
  },
};
