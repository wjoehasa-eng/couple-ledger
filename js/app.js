/* 우리집 가계부 — 앱 셸, 탭, 가져오기/내보내기 */
import { loadAll, mergeRows, clearTx, getMeta, setMeta, buildBackup } from './store.js';
import { parseCsv, parseBackup } from './csv.js';
import { buildDemoRows } from './demo.js';
import { homeView } from './home.js';
import { patternView } from './pattern.js';
import { diagnosisView } from './diagnosis.js';
import { listView, listBody } from './list.js';
import { getSyncUrl, captureFromLocation, buildSyncLink, pullSync, pushSync, clearSyncUrl } from './sync.js';
import { KRW, won, man, esc, download, debounce } from './util.js';

/* 시뮬레이터 입력은 월 소득 · 준비금 목표 · 입주 예정일 셋뿐 */
const DEFAULT_SCENARIO = { income: 600, reserve: 1500, moveInMonth: '2028-09' };

/* 화면 선택 취향은 이 기기의 localStorage에만 남긴다 (기록이 아니라 보기 설정) */
const LS_BENCH = 'couple_ledger_bench_v1';
const LS_CAT = 'couple_ledger_catmode_v1';
const LS_BENCH_CUSTOM = 'couple_ledger_bench_custom_v1';
const LS_SIM = 'couple_ledger_sim_v1';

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

function readScenario() {
  const v = readJson(LS_SIM);
  if (!v) return null;
  const out = {};
  const income = Number(v.income);
  const reserve = Number(v.reserve);
  if (isFinite(income) && income >= 0) out.income = income;
  if (isFinite(reserve) && reserve >= 0) out.reserve = reserve;
  if (typeof v.moveInMonth === 'string' && /^\d{4}-\d{2}$/.test(v.moveInMonth)) out.moveInMonth = v.moveInMonth;
  return Object.keys(out).length ? out : null;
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

const app = {
  rows: [],
  meta: {},
  tab: 'home',
  period: 'ALL',
  threshold: 400000,
  bench: readChoice(LS_BENCH, 'all4', ['all4', 'preschool']),
  catMode: readChoice(LS_CAT, 'raw', ['raw', 'clean']),
  benchCustom: readBenchCustom(),
  benchEdit: false,
  thrOpen: false,
  chartMonth: null,
  openCat: null,
  openRec: null,
  catAll: false,
  recOpen: false,
  scenario: { ...DEFAULT_SCENARIO, ...(readScenario() || {}) },
  list: { q: '', subject: '', writer: '', category: '', month: '', sort: 'date', limit: 100 },
  syncUrl: null,
  syncOk: false,
  syncError: null,
  syncStats: null,
  syncAt: null,
};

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

/* ---------- render ---------- */
function render() {
  const active = document.activeElement;
  const focusId = active && active.id ? active.id : null;

  titleEl.textContent = TITLES[app.tab] || '우리집 가계부';
  demoTag.hidden = !app.meta.demo;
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
      <div class="pillar"><span class="pillar__ic">3</span><div><b>입주·육아 준비 계산까지</b><p>남는 돈과 준비금이 모이는 시점을 계산해요.</p></div></div>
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
      app.rows = [];
      await setMeta({ demo: false });
      app.meta.demo = false;
    }
    const r = await pullSync(app.syncUrl);
    app.syncOk = true;
    app.syncStats = r;
    app.syncAt = new Date().toISOString();
    if (r.added > 0) {
      app.rows = await loadAll();
      app.list.limit = 100;
      app.tab = 'home';
    }
    if (!opts.quiet) {
      render();
      if (r.added > 0) toast(`동기화 완료 · ${KRW.format(app.rows.length)}건`, 'ok');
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
  if (!app.syncUrl || !app.syncOk || !app.rows.length) return;
  try {
    const r = await pushSync(app.syncUrl, app.rows);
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
    app.rows = [];
    await setMeta({ demo: false });
    app.meta.demo = false;
  }
}

async function importFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const all = [];
  let skipped = 0;
  let jsonError = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    try {
      const text = await readFileText(f);
      const res = isJsonFile(f) ? parseBackup(text) : parseCsv(text);
      if (isJsonFile(f) && res.error && !res.rows.length) jsonError = res.error;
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
  app.rows = await loadAll();
  await setMeta({ demo: false });
  app.meta.demo = false;
  app.list.limit = 100;
  app.tab = 'home';
  render();

  const parts = [`새로 ${res.added.toLocaleString('ko-KR')}건을 담았어요`];
  if (res.dup) parts.push(`이미 있던 ${res.dup.toLocaleString('ko-KR')}건은 건너뛰었어요`);
  if (skipped) parts.push(`읽지 못한 줄 ${skipped}개`);
  toast(parts.join(' · '), 'ok');
  pushToSync();
}

async function exportBackup() {
  if (!app.rows.length) { toast('내보낼 기록이 없어요', 'err'); return; }
  const backup = buildBackup(app.rows);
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
      app.rows = [];
      await setMeta({ demo: false });
      app.meta.demo = false;
      app.list = { q: '', subject: '', writer: '', category: '', month: '', sort: 'date', limit: 100 };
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
    app.rows = await loadAll();
    await setMeta({ demo: true });
    app.meta.demo = true;
    app.tab = 'home';
    app.period = 'ALL';
    render();
    toast('샘플 데이터로 둘러보는 중이에요');
  };
  if (app.rows.length && !app.meta.demo) {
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

const persistMeta = debounce(() => {
  setMeta({
    period: app.period,
    threshold: app.threshold,
    scenario: app.scenario,
  });
  writeJson(LS_SIM, app.scenario);
}, 400);

document.addEventListener('click', (e) => {
  const closeEl = e.target.closest('[data-close]');
  if (closeEl && !e.target.closest('[data-action]')) { closeOverlay(); return; }

  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) { setTab(tabBtn.dataset.tab); return; }

  const periodBtn = e.target.closest('[data-period]');
  if (periodBtn) {
    app.period = periodBtn.dataset.period;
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
    else if (a === 'bench-edit') { app.benchEdit = !app.benchEdit; render(); }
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
    else if (a === 'list-more') {
      app.list.limit += 200;
      const body = $('#listBody');
      if (body) body.innerHTML = listBody(app);
    } else if (a === 'filter-reset') {
      app.list = { ...app.list, q: '', subject: '', writer: '', category: '', month: '', limit: 100 };
      render();
    } else if (a === 'reset-sim') {
      app.scenario = { ...DEFAULT_SCENARIO };
      writeJson(LS_SIM, app.scenario);
      persistMeta();
      render();
      toast('기본값으로 되돌렸어요');
    }
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.matches('[data-act="threshold"]')) {
    app.threshold = Number(t.value);
    const panelValue = document.querySelector('.thr-panel__value b');
    if (panelValue) panelValue.textContent = won(app.threshold);
    const chip = document.querySelector('[data-act="thr-toggle"]');
    if (chip) chip.textContent = `큰 지출 ${man(app.threshold)}↑`;
    return;
  }
  if (t.matches('[data-search]')) {
    app.list.q = t.value;
    app.list.limit = 100;
    const body = $('#listBody');
    if (body) body.innerHTML = listBody(app);
    return;
  }
  if (t.matches('[data-sim]')) {
    const key = t.dataset.sim;
    if (key === 'moveInMonth') {
      if (!/^\d{4}-\d{2}$/.test(String(t.value || ''))) return;
      app.scenario.moveInMonth = t.value;
    } else {
      app.scenario[key] = Math.max(0, Number(t.value) || 0);
    }
    persistMeta();
    renderDebounced();
    return;
  }
  if (t.matches('[data-benchstd]')) {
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
  if (t.matches('[data-filter]')) {
    app.list[t.dataset.filter] = t.value;
    app.list.limit = 100;
    render();
  }
});

const renderDebounced = debounce(() => render(), 350);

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
  app.rows = rows;
  app.meta = meta || {};
  if (meta?.period) app.period = meta.period;
  if (meta?.threshold) app.threshold = meta.threshold;
  if (meta?.scenario) app.scenario = { ...DEFAULT_SCENARIO, ...meta.scenario };
  const savedSim = readScenario();
  if (savedSim) app.scenario = { ...app.scenario, ...savedSim };
  /* 예전 버전(고정 저축·교육비 증가·준비 기간) 입력값은 쓰지 않는다 */
  delete app.scenario.fixed;
  delete app.scenario.eduUp;
  delete app.scenario.months;
  if (!/^\d{4}-\d{2}$/.test(String(app.scenario.moveInMonth || ''))) app.scenario.moveInMonth = DEFAULT_SCENARIO.moveInMonth;

  // #s= 링크로 들어왔거나 전에 연결한 적이 있으면, 첫 화면 전에 먼저 받아온다.
  const linked = captureFromLocation() || getSyncUrl();
  if (linked) {
    app.syncUrl = linked;
    if (!app.rows.length) renderLoading();
    await runSync({ quiet: true });
  }

  render();

  if (app.syncUrl) {
    if (app.syncStats && app.syncStats.added > 0) {
      toast(`동기화 완료 · ${KRW.format(app.rows.length)}건`, 'ok');
    } else if (app.syncError && !app.rows.length) {
      toast(app.syncError, 'err');
    }
  }

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    const reg = () => navigator.serviceWorker.register('./sw.js').catch(() => {});
    if (document.readyState === 'complete') reg();
    else window.addEventListener('load', reg);
  }
}

boot();

/* 앱을 켜 둔 채로 #s= 링크를 붙여 넣어도 바로 연결되게 */
window.addEventListener('hashchange', async () => {
  const linked = captureFromLocation();
  if (!linked) return;
  app.syncUrl = linked;
  await runSync();
});

/* 테스트용 — Playwright에서 상태를 읽는다 */
window.__ledger = {
  state: app,
  benchCustom: () => JSON.parse(JSON.stringify(app.benchCustom || {})),
  sync: () => ({ url: app.syncUrl, ok: app.syncOk, error: app.syncError, at: app.syncAt, stats: app.syncStats }),
  totals() {
    const total = app.rows.reduce((s, r) => s + r.amount, 0);
    const months = new Set(app.rows.map((r) => r.date.slice(0, 7)));
    return { rows: app.rows.length, total, months: months.size };
  },
};
