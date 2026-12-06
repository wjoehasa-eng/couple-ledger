"""입금(수입) 분류 수정 검증 — 로컬 서버 + Playwright/Chromium (390×844)
    python3 work/_audit/couple-ledger/test/income_check.py
    스크린샷: downloads/couple-ledger/income-*.png

  확인하는 것
   ① CSV의 '입금'/'수입' 행이 수입으로 저장되고, 총지출·카테고리·월별 집계에서 빠진다
      (12,000 + 35,000 + 5,000 = 52,000원 / 입금 5,001,000원)
   ② 내역 탭 합계가 '지출 합계 · 입금'으로 나뉘고 입금 행은 +로 보인다
   ③ 진단 탭 '월별 남는 돈' — 소득을 한 번도 안 넣었을 때 '기본 600만 원 기준'을 화면에 밝힌다
   ④ 예전 버전이 '입금'을 '지출'로 저장해 둔 행은, 같은 파일을 다시 올리면 새 행을 만들지 않고
      구분만 수입으로 바로잡는다(중복 없음)
"""
import asyncio, threading, functools, re, json, sys
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.async_api import async_playwright

ROOT = "/workspace/work/_audit/couple-ledger"
PORT = 8815
OUT = "/workspace/downloads/couple-ledger"

fails = []

CSV = """날짜,입금/출금,입력자,주체,카테고리,지불 방식,메모,금액
2026-11-01,출금,나,우리,식비,카드,점심,12000
2026-11-02,출금,나,우리,생필품,카드,장보기,35000
2026-11-05,입금,나,우리,수입,계좌,월급,5000000
2026-11-06,지출,나,우리,카페,카드,커피,5000
2026-11-07,수입,나,우리,이자,계좌,이자,1000
"""

CSV_SALARY_ONLY = """날짜,입금/출금,입력자,주체,카테고리,지불 방식,메모,금액
2026-11-05,입금,나,우리,수입,계좌,월급,5000000
"""


def check(label, ok, got=None):
    print(("  OK  " if ok else "  FAIL") + " " + label + ("" if got is None else "  → " + str(got)))
    if not ok:
        fails.append(label)


class Q(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def serve():
    h = functools.partial(Q, directory=ROOT)
    threading.Thread(target=lambda: ThreadingHTTPServer(("127.0.0.1", PORT), h).serve_forever(), daemon=True).start()


def won_of(txt):
    m = re.search(r"([\d,]+)\s*원", txt or "")
    return int(m.group(1).replace(",", "")) if m else None


async def page_ready(pg, base):
    await pg.goto(base, wait_until="load")
    await pg.wait_for_timeout(900)


async def tab(pg, name):
    await pg.click('#tabbar button[data-tab="%s"]' % name)
    await pg.wait_for_timeout(350)


async def main():
    serve()
    base = f"http://127.0.0.1:{PORT}/index.html"
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="light", locale="ko-KR")
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)

        # ① CSV 불러오기
        print("\n[①] 입금·출금이 섞인 CSV 불러오기")
        await page_ready(pg, base)
        await pg.set_input_files("#csvInput", {"name": "bu.csv", "mimeType": "text/csv",
                                              "buffer": CSV.encode("utf-8")})
        await pg.wait_for_timeout(1200)
        toast = await pg.inner_text("#toast")
        check("불러오기 알림", "5건" in toast, toast)

        await tab(pg, "home")
        hero = await pg.inner_text(".hero__amount")
        meta = await pg.inner_text(".hero__meta")
        check("홈 총지출 52,000원 (입금 제외)", won_of(hero) == 52000, hero)
        check("홈 거래 3건 (입금 2건 제외)", "3건" in meta.replace(" ", ""), meta.replace("\n", " "))
        await pg.screenshot(path=f"{OUT}/income-01-home.png")

        # ② 내역
        print("\n[②] 내역 합계 · 입금 행 표시")
        await tab(pg, "list")
        head = await pg.inner_text(".list-head")
        check("내역 5건", "5건" in head.replace(" ", ""), head.replace("\n", " "))
        check("지출 합계 52,000원", "지출 합계 52,000원" in head.replace("\n", " "), head.replace("\n", " "))
        check("입금 5,001,000원 따로 표시", "입금 5,001,000원" in head.replace("\n", " "), head.replace("\n", " "))
        body = await pg.inner_text("#view")
        check("입금 행 + 표시", "+5,000,000원" in body.replace(" ", ""), "+5,000,000원" in body.replace(" ", ""))
        await pg.screenshot(path=f"{OUT}/income-02-list.png")

        # ③ 진단 — 기본 600만 원 표기
        print("\n[③] 진단 '월별 남는 돈' — 소득 미입력 기본값 표기")
        await tab(pg, "diagnosis")
        state = await pg.inner_text("#mi-state")
        check("기본 600만 원 기준 표기", "기본" in state and "600만 원" in state, state.replace("\n", " "))
        spend = await pg.inner_text("#mi-spend")
        left = await pg.inner_text("#mi-left")
        check("이 달 지출 52,000원", won_of(spend) == 52000, spend)
        check("남는 돈 5,948,000원 (600만 − 5.2만)", won_of(left) == 5948000, left)
        label = await pg.inner_text(".mi .result__label")
        check("결과 라벨에 기본값 기준 표시", "기본 600만 원 기준" in label, label)
        await pg.screenshot(path=f"{OUT}/income-03-diagnosis.png")

        # ④ 예전에 '지출'로 저장된 입금 행 — 다시 올리면 구분만 고친다
        print("\n[④] 예전 버전이 '지출'로 저장한 입금 행 바로잡기")
        pg2 = await ctx.new_page()
        pg2.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        pg2.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
        await page_ready(pg2, base)
        seeded = await pg2.evaluate("""async () => {
          const row = { key:'legacy-1', base:'legacybase', date:'2026-11-05', type:'지출',
                        writer:'나', subject:'우리', category:'수입', pay:'계좌', memo:'월급', amount:5000000 };
          const q = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
          const db = await q(indexedDB.open('couple-ledger', 1));
          await new Promise((res, rej) => {
            const tx = db.transaction(['tx', 'meta'], 'readwrite');
            const os = tx.objectStore('tx');
            os.clear();
            os.put(row);
            tx.objectStore('meta').clear();
            tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
          });
          db.close();
          return true;
        }""")
        check("예전 데이터 심기", seeded is True)
        await pg2.reload(wait_until="load"); await pg2.wait_for_timeout(900)
        before = await pg2.inner_text(".hero__amount")
        check("고치기 전에는 지출로 잡힘 (500만 원)", won_of(before) == 5000000, before)
        await pg2.set_input_files("#csvInput", {"name": "bu.csv", "mimeType": "text/csv",
                                               "buffer": CSV_SALARY_ONLY.encode("utf-8")})
        await pg2.wait_for_timeout(1200)
        toast2 = await pg2.inner_text("#toast")
        check("바로잡음 알림", "수입으로 바로잡았" in toast2, toast2)
        await tab(pg2, "home")
        after = await pg2.inner_text(".hero__amount")
        meta2 = await pg2.inner_text(".hero__meta")
        check("바로잡은 뒤 지출 0원", won_of(after) == 0, after)
        check("바로잡은 뒤 거래 0건", "0건" in meta2.replace(" ", ""), meta2.replace("\n", " "))
        await tab(pg2, "list")
        head2 = await pg2.inner_text(".list-head")
        check("행이 중복되지 않음 (1건)", "1건" in head2.replace(" ", ""), head2.replace("\n", " "))
        check("입금 5,000,000원으로 표시", "입금 5,000,000원" in head2.replace("\n", " "), head2.replace("\n", " "))
        await pg2.screenshot(path=f"{OUT}/income-04-legacy-fixed.png")

        print("\n콘솔 에러:", errs if errs else "없음")
        check("콘솔 에러 0", len(errs) == 0, errs[:3])
        await b.close()

    print("\n결과:", "전부 통과" if not fails else ("실패 %d건 — %s" % (len(fails), fails)))
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
