/**
 * 우리집 가계부 — 잠금 항목 전용 비공개 시트 백엔드 (Google Apps Script)
 * ──────────────────────────────────────────────────────────────
 * 부부 공동 가계부(#s=)와는 완전히 분리된, 나만 보는 잠금 항목(비밀지출)만
 * 이 스프레드시트의 '잠금항목' 탭에 보관합니다. 앱을 지우거나 기기를 바꿔도
 * 여기 남아 있어서, 잠금 전용 링크(#l=)로 다시 불러올 수 있습니다.
 *
 * [설치 순서]
 * 1. 프로젝트 이름을 '제목 없는 프로젝트'에서 '우리집 가계부 잠금항목'으로 먼저 변경하세요.
 *    (편집기 왼쪽 위 '제목 없는 프로젝트' 클릭 → 이름 입력 → 이름 바꾸기)
 * 2. 이 시트의 ID를 알려 줍니다. 아래 SPREADSHEET_ID 에 직접 넣거나,
 *    (권장) 왼쪽 '프로젝트 설정' → 스크립트 속성에 이름 SPREADSHEET_ID, 값 <시트 ID>로 저장하세요.
 *    이 시트에 붙은 스크립트로 열었다면 둘 다 비워 두어도 이 시트를 찾습니다.
 * 3. 편집기에서 setup 함수를 한 번 실행해 '잠금항목' 탭과 머리글을 만듭니다.
 * 4. 오른쪽 위 [배포] → [새 배포] → 유형 '웹 앱'
 *      - 설명: 우리집 가계부 잠금항목
 *      - 다음 사용자로 실행: 나
 *      - 액세스 권한: 모든 사용자
 *    → 나오는 웹 앱 주소(…/exec)를 앱의 자물쇠 → '잠금 시트'에 붙여넣고 [연결]을 누릅니다.
 *
 * [규칙]
 * - 이 스크립트는 위 시트에만 접근합니다. 다른 파일은 읽지도 쓰지도 않습니다.
 * - 웹 앱 주소는 열쇠와 같습니다. 공개 저장소·SNS·채팅방에 올리지 마세요.
 * - 저장하는 값은 날짜·금액·분류·메모뿐입니다. 이름·연락처·위치 정보는 담지 않습니다.
 * - 시트에 기록이 있는데 빈 목록이 들어오면, 명시적 forceEmpty 가 아니면 덮어쓰지 않습니다.
 */

/* ── 설정 ─────────────────────────────────────────────── */
var SPREADSHEET_ID = '';          // 이 시트에 붙은 스크립트면 비워 두어도 됩니다.
var SHEET_NAME = '잠금항목';
var BACKUP_SHEET = '백업';
var TZ = 'Asia/Seoul';
var HEADERS = ['id', 'date', 'amount', 'cat', 'memo', 'createdAt', 'updatedAt'];
var APP = 'couple-ledger-secret';
var VERSION = 1;

/* ── 진입점 ───────────────────────────────────────────── */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var callback = p.callback || '';
  var action = String(p.action || 'ping');
  try {
    if (action === 'ping') return json_(ping_(), callback);
    if (action === 'load') return json_(load_(), callback);
    if (action === 'save' || action === 'replace') {
      return json_(save_(rowsFrom_(p.rows, p.row), isTrue_(p.forceEmpty)), callback);
    }
    if (action === 'delete') return json_(remove_(p.id), callback);
    if (action === 'append') return json_(append_(rowsFrom_(p.row, null)[0]), callback);
    return json_({ ok: false, error: '알 수 없는 action: ' + action }, callback);
  } catch (err) {
    return json_({ ok: false, error: errString_(err) }, callback);
  }
}

function doPost(e) {
  var p = (e && e.parameter) || {};
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {};
  } catch (err) {
    body = {};
  }
  if (typeof body !== 'object' || body === null) body = {};
  for (var k in p) {
    if (Object.prototype.hasOwnProperty.call(p, k) && !(k in body)) body[k] = p[k];
  }

  var callback = p.callback || body.callback || '';
  var action = String(body.action || (body.rows ? 'save' : (body.id ? 'delete' : 'ping')));
  try {
    if (action === 'ping') return json_(ping_(), callback);
    if (action === 'load') return json_(load_(), callback);
    if (action === 'save' || action === 'replace') {
      return json_(save_(rowsFrom_(body.rows, body.row), isTrue_(body.forceEmpty)), callback);
    }
    if (action === 'append') return json_(append_(rowsFrom_(body.row, null)[0]), callback);
    if (action === 'delete') return json_(remove_(body.id), callback);
    if (action === 'clear') return json_(save_([], true), callback);
    return json_({ ok: false, error: '알 수 없는 action: ' + action }, callback);
  } catch (err) {
    return json_({ ok: false, error: errString_(err) }, callback);
  }
}

function json_(obj, callback) {
  var text = JSON.stringify(obj);
  if (callback) {
    return ContentService.createTextOutput(callback + '(' + text + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

/* ── 읽기 ─────────────────────────────────────────────── */
function ping_() {
  var rows = [];
  var err = '';
  try { rows = readRows_(); } catch (e) { err = errString_(e); }
  return {
    ok: !err,
    app: APP,
    version: VERSION,
    time: nowStr_(),
    sheet: SHEET_NAME,
    count: rows.length,
    total: rows.reduce(function (s, r) { return s + (Number(r.amount) || 0); }, 0),
    error: err || undefined
  };
}

function load_() {
  var rows = readRows_();
  return {
    ok: true,
    app: APP,
    count: rows.length,
    updatedAt: nowStr_(),
    rows: rows
  };
}

/* ── 저장(전체 교체) ──────────────────────────────────── */
function save_(rows, forceEmpty) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) { /* 잠금을 못 잡아도 아래 방어로 진행 */ }
  try {
    var sh = sheet_();
    var prev = readRows_(sh);

    /* 빈 값 덮어쓰기 방지 — 시트에 기록이 있는데 빈 목록이 오면 막는다 */
    if (prev.length && (!rows || !rows.length) && forceEmpty !== true) {
      return {
        ok: false,
        blocked: 'empty-overwrite',
        count: prev.length,
        error: '시트에 ' + prev.length + '건이 있는데 빈 목록이 와서 덮어쓰기를 막았습니다. 정말 비우려면 forceEmpty 를 함께 보내 주세요.'
      };
    }

    backup_(prev);
    writeRows_(sh, rows || []);
    return { ok: true, count: (rows || []).length, savedAt: nowStr_() };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/* ── 한 건 추가/갱신 ──────────────────────────────────── */
function append_(row) {
  var clean = normalize_(row);
  if (!clean) return { ok: false, error: '행 형식이 올바르지 않습니다.' };
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) {}
  try {
    var sh = sheet_();
    var last = sh.getLastRow();
    if (last >= 2) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === clean.id) {
          sh.getRange(i + 2, 1, 1, HEADERS.length).setValues([rowValues_(clean)]);
          return { ok: true, mode: 'update', id: clean.id, count: last - 1, savedAt: nowStr_() };
        }
      }
    }
    sh.getRange(sh.getLastRow() + 1, 1, 1, HEADERS.length).setValues([rowValues_(clean)]);
    return { ok: true, mode: 'append', id: clean.id, count: sh.getLastRow() - 1, savedAt: nowStr_() };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/* ── 한 건 삭제 ───────────────────────────────────────── */
function remove_(id) {
  var key = String(id || '');
  if (!key) return { ok: false, error: 'id 가 없습니다.' };
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) {}
  try {
    var sh = sheet_();
    var last = sh.getLastRow();
    if (last >= 2) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === key) {
          sh.deleteRow(i + 2);
          return { ok: true, deleted: key, count: sh.getLastRow() - 1, savedAt: nowStr_() };
        }
      }
    }
    return { ok: true, deleted: null, count: Math.max(0, sh.getLastRow() - 1), savedAt: nowStr_() };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/* ── 시트 ─────────────────────────────────────────────── */
function ss_() {
  var id = SPREADSHEET_ID || '';
  if (!id) {
    /* 시트 ID는 코드에 적지 않고 '프로젝트 설정 → 스크립트 속성'에 두는 것을 권합니다 */
    try { id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || ''; } catch (e) { id = ''; }
  }
  if (id) return SpreadsheetApp.openById(id);
  var active = null;
  try { active = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { active = null; }
  if (active) return active;
  throw new Error('SPREADSHEET_ID 를 확인해 주세요. (이 시트에 붙은 스크립트가 아니면 시트 주소의 /d/<ID>/ 값을 넣어야 합니다.)');
}

function sheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  ensureHeader_(sh);
  return sh;
}

function ensureHeader_(sh) {
  var first = [];
  if (sh.getLastRow() >= 1) {
    first = sh.getRange(1, 1, 1, HEADERS.length).getValues()[0].map(function (v) { return String(v || '').trim(); });
  }
  var same = first.length === HEADERS.length && first.every(function (v, i) { return v === HEADERS[i]; });
  if (!same) {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
  sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#E8F1FF');
  sh.setFrozenRows(1);
  /* 날짜·id·메모 열은 글자 그대로 보관해 앱이 적은 값을 시트가 바꾸지 않게 한다 */
  ['A', 'B', 'E', 'F', 'G'].forEach(function (col) {
    sh.getRange(col + '2:' + col).setNumberFormat('@');
  });
}

function readRows_(sh) {
  sh = sh || sheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var values = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var raw = {
      id: row[0],
      date: row[1],
      amount: row[2],
      cat: row[3],
      memo: row[4],
      createdAt: row[5],
      updatedAt: row[6]
    };
    var clean = normalize_(raw);
    if (clean) out.push(clean);
  }
  return out;
}

function writeRows_(sh, rows) {
  var clean = [];
  for (var i = 0; i < (rows || []).length; i++) {
    var r = normalize_(rows[i]);
    if (r) clean.push(rowValues_(r));
  }
  var last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, HEADERS.length).clearContent();
  if (clean.length) {
    sh.getRange(2, 1, clean.length, HEADERS.length).setValues(clean);
  }
  sh.getRange('A2:G').setNumberFormat('@');
}

/* ── 값 다듬기 ────────────────────────────────────────── */
function normalize_(r) {
  if (!r || typeof r !== 'object') return null;
  var id = String(r.id == null ? '' : r.id).trim();
  var date = dateString_(r.date);
  var amount = Math.round(Number(r.amount));
  if (!id || !date || !isFinite(amount) || amount <= 0) return null;
  var cat = String(r.cat == null ? r.category : r.cat);
  if (!cat) cat = '기타';
  return {
    id: id,
    date: date,
    amount: amount,
    cat: cat.slice(0, 20),
    memo: String(r.memo == null ? '' : r.memo).slice(0, 40),
    createdAt: String(r.createdAt || ''),
    updatedAt: String(r.updatedAt || nowStr_())
  };
}

function rowValues_(r) {
  return [r.id, r.date, r.amount, r.cat, r.memo, r.createdAt, r.updatedAt];
}

function dateString_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim();
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? (m[1] + '-' + m[2] + '-' + m[3]) : '';
}

function rowsFrom_(rows, single) {
  var list = rows;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (e) { list = null; }
  }
  /* 한 건짜리 객체가 바로 온 경우도 행 목록으로 받는다 */
  if (list && !Array.isArray(list) && typeof list === 'object') list = [list];
  if ((!list || !list.length) && single) {
    if (typeof single === 'string') { try { single = JSON.parse(single); } catch (e) { single = null; } }
    list = single ? [single] : [];
  }
  return Array.isArray(list) ? list : [];
}

function isTrue_(v) {
  return v === true || v === 1 || String(v).toLowerCase() === 'true' || String(v) === '1';
}

function errString_(err) {
  return String((err && err.message) || err || '알 수 없는 오류');
}

function nowStr_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

/* ── 백업 (하루 1회, 최근 20개) ───────────────────────── */
function backup_(prevRows) {
  try {
    if (!prevRows || !prevRows.length) return;
    var ss = ss_();
    var sh = ss.getSheetByName(BACKUP_SHEET);
    if (!sh) {
      sh = ss.insertSheet(BACKUP_SHEET);
      sh.getRange(1, 1, 1, 3).setValues([['시각', '건수', 'JSON']]).setFontWeight('bold').setBackground('#F1F3F5');
      sh.setFrozenRows(1);
    }
    var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var last = sh.getLastRow();
    var json = JSON.stringify(prevRows);
    if (last >= 2) {
      var lastTime = String(sh.getRange(last, 1, 1, 1).getValue() || '');
      if (lastTime.indexOf(today) === 0) {
        sh.getRange(last, 2, 1, 2).setValues([[prevRows.length, json]]);
        return;
      }
    }
    sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[nowStr_(), prevRows.length, json]]);
    var rows = sh.getLastRow();
    if (rows > 21) sh.deleteRows(2, rows - 21);
  } catch (e) {
    /* 백업 실패가 저장을 막지 않게 */
  }
}

/* ── 처음 한 번 실행: 탭·머리글 준비 ──────────────────── */
function setup() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    var sheets = ss.getSheets();
    var first = sheets.length ? sheets[0] : null;
    if (first && first.getLastRow() === 0 && /^(Sheet1|시트1|Sheet 1)$/.test(first.getName())) {
      first.setName(SHEET_NAME);
      sh = first;
    } else {
      sh = ss.insertSheet(SHEET_NAME);
    }
  }
  ensureHeader_(sh);
  if (sh.getColumnWidth(3) < 90) {
    sh.setColumnWidth(1, 150);
    sh.setColumnWidth(2, 100);
    sh.setColumnWidth(3, 100);
    sh.setColumnWidth(4, 90);
    sh.setColumnWidth(5, 240);
    sh.setColumnWidth(6, 150);
    sh.setColumnWidth(7, 150);
  }
  return { ok: true, sheet: sh.getName(), headers: HEADERS, rows: Math.max(0, sh.getLastRow() - 1), time: nowStr_() };
}
