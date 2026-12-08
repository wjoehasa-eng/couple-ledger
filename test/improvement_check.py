"""우리집 가계부 전면 개선(작업 1~4) + v1.5.0 개선 검증 — 로컬 서버 + Playwright/Chromium.
    python3 test/improvement_check.py
    스크린샷: /workspace/downloads/couple-ledger/*.png

  확인하는 것
   [작업1] 월별 남는 돈이 수입을 지출로 더하지 않음 / 월평균·소비지표가 진행 중인 당월을 뺌 /
           소비지표에서 보험 분리·편의점 반영
   [작업2] 10개 생활 그룹(생필품 삼겹살·반찬이 외식으로 새지 않음, 건강 속 보험은 고정비, 배민·쿠팡이츠는 외식) /
           카페·커피 통합(펼치면 브랜드별) / 반복 지출이 고른 기간을 따름(1개월이면 최근 6개월)
   [작업3] 내 목표 기준 350만 원 8개 항목
   [작업4] 홈 페이스·3층 구성·아이 지출 합계·입력자 이동 / 패턴 편의 비용·변동비만 보기·드릴다운
   [v1.5.0] 월평균이 마감 달 기준으로 통일(3층·주체별·카테고리·편의 비용·연도별) /
           이번 달 페이스를 경상 지출로 재계산(보험·비정기 제외) / 기본 내 목표 기준과 생활 그룹 매핑 /
           쿠팡이츠·전기·수도 분류 / 내역 검색 시 입력자별 비중 즉시 갱신 / 예전 '지출' 입금 행 바로잡기
   그 밖에 콘솔 에러·경고·요청 실패 0건, 모바일(390×844)·데스크톱(1280×800) 레이아웃.
"""
import asyncio, threading, functools, re, json, sys, tempfile, os
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.async_api import async_playwright

ROOT = "/workspace/work/couple-ledger"
PORT = 8823
BASE = os.environ.get("LEDGER_BASE") or f"http://127.0.0.1:{PORT}/"
OUT = os.environ.get("LEDGER_OUT", "/workspace/downloads/couple-ledger")
LIVE = bool(os.environ.get("LEDGER_BASE"))
fails = []
logs = []


def check(label, ok, got=None):
    print(("  OK  " if ok else "  FAIL") + " " + label + ("" if got is None else "  → " + str(got)))
    logs.append((label, ok, got))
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


def num_of(txt):
    m = re.search(r"([\d,]+)", txt or "")
    return int(m.group(1).replace(",", "")) if m else None


def pct_of(txt):
    m = re.search(r"(\d+(?:\.\d+)?)%", txt or "")
    return float(m.group(1)) if m else None


def attach(page, bucket):
    page.on("console", lambda m: bucket.append((m.type, m.text[:400])) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: bucket.append(("pageerror", str(e)[:400])))
    page.on("requestfailed", lambda r: bucket.append(("requestfailed", r.url)))


async def open_demo(page):
    await page.goto(BASE, wait_until="load")
    await page.wait_for_timeout(700)
    await page.click('[data-action="demo"]')
    await page.wait_for_selector(".pace", timeout=8000)
    await page.wait_for_timeout(3000)   # 토스트가 사라진 뒤 화면을 찍는다



async def shot(page, selector, path):
    """카드 하나를 잘리지 않게 찍는다 — 잠시 화면을 길게 만들어 스크롤 없이 담는다."""
    vp = page.viewport_size
    await page.set_viewport_size({"width": vp["width"], "height": 1800})
    await page.wait_for_timeout(180)
    try:
        await page.locator(selector).first.screenshot(path=path)
    finally:
        await page.set_viewport_size({"width": vp["width"], "height": vp["height"]})
        await page.wait_for_timeout(120)

async def tab(page, name):
    await page.click(f'[data-tab="{name}"]')
    await page.wait_for_timeout(350)


async def main():
    if not LIVE:
        serve()
    os.makedirs(OUT, exist_ok=True)
    console = []
    async with async_playwright() as p:
        browser = await p.chromium.launch()

        # ================= 모바일 390×844 =================
        ctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page = await ctx.new_page()
        attach(page, console)
        await open_demo(page)

        print("\n== [작업4-1] 홈 ==")
        view = await page.inner_text("#view")
        check("홈: 이번 달 경상 지출 페이스 카드", await page.locator(".pace").count() == 1)
        pace_head = await page.inner_text(".pace__head")
        check("페이스 카드가 '경상 지출' 기준(v1.5.0)", "경상 지출 페이스" in pace_head, pace_head.replace("\n", " "))
        pace_txt = await page.inner_text(".pace__text")
        check("페이스 문장 형식(이달 N% 지났고 경상 생활비 … 예상 월말 …)",
              bool(re.search(r"이달 \d+% 지났고 경상 생활비 .+을 썼어요\. 예상 월말", pace_txt)), pace_txt)
        check("페이스에 예상 월말 금액 표시", "예상 월말" in pace_txt)
        check("페이스 눈금에 '경상 목표 소진'", "경상 목표 소진" in await page.inner_text(".pace__scale"))
        pace = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const cur = A.openMonth();
          let fixed = 0, variable = 0, excluded = 0;
          for (const r of A.expensesOnly(st.rows)) {
            if (r.date.slice(0, 7) !== cur) continue;
            if (A.isBenchExcluded(r)) { excluded += r.amount; continue; }
            const L = A.spendingLayer(r, 400000);
            if (L === 'irregular') { excluded += r.amount; continue; }
            if (L === 'fixed') fixed += r.amount; else variable += r.amount;
          }
          return { fixed, variable, excluded, regular: fixed + variable };
        }""")
        check("페이스 '경상 생활비'에 보험·비정기 제외", ("보험·비정기" in pace_txt) == (pace["excluded"] > 0), pace)
        pace_amount = await page.evaluate("""async () => {
          const U = await import(new URL('js/util.js', document.baseURI).href);
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const cur = A.openMonth();
          let regular = 0;
          for (const r of A.expensesOnly(st.rows)) {
            if (r.date.slice(0, 7) !== cur) continue;
            if (A.isBenchExcluded(r)) continue;
            const L = A.spendingLayer(r, 400000);
            if (L === 'irregular') continue;
            regular += r.amount;
          }
          const t = U.man(regular);
          const exp = t.endsWith('원') ? t : t + ' 원';
          return { regular, expected: exp, has: document.querySelector('.pace__text').innerText.includes(exp) };
        }""")
        check("페이스 경상 생활비 금액 = 고정비 + 변동비(보험·비정기 제외)", pace_amount["has"], pace_amount)
        fill_w = await page.get_attribute(".pace__fill", "style")
        mark_l = await page.get_attribute(".pace__mark", "style")
        check("페이스 진행 바(채움)와 날짜 기준선 표시", "width" in (fill_w or "") and "left" in (mark_l or ""), (fill_w, mark_l))

        layers = await page.locator(".layer-row").count()
        check("생활비 구성 3층 구조(고정/변동/비정기)", layers == 3, layers)
        layer_names = await page.locator(".layer-row__name").all_inner_texts()
        check("3층 이름", all(k in " ".join(layer_names) for k in ["고정비", "통제가능 변동비", "비정기"]), layer_names)
        insight = await page.inner_text(".layer-insight")
        check("'내가 실제로 줄일 수 있는 돈' 노출", "줄일 수 있는 돈" in insight and "원" in insight, insight.replace("\n", " "))
        lay = await page.evaluate("window.__ledger.layers()")
        check("3층 합계 = 총지출", lay["fixed"] + lay["variable"] + lay["irregular"] == lay["total"], lay)
        hero_total = won_of(await page.inner_text(".hero__amount"))
        check("3층 합계가 히어로 총지출과 일치", hero_total == lay["total"], (hero_total, lay["total"]))
        check("비정기 큰 지출(타이어)이 변동비로 새지 않음", lay["irregular"] > 0 and lay["irregularCount"] > 0)
        thr = await page.inner_text('[data-act="thr-toggle"]')
        check("기준 금액 칩 이름이 '특별비 기준'", "특별비 기준" in thr, thr)

        kid = await page.inner_text(".kid-badge")
        check("아이 지출 합계 배지", "아이 지출 합계" in kid and "아들 + 아기" in kid and "원" in kid, kid.replace("\n", " "))
        check("홈에서 입력자별 비중 카드 제거", "입력자별 비중" not in view)
        check("주체별 비중은 그대로", "주체별 비중" in view)

        drill = page.locator('[data-drill="month"]')
        check("월별 추이에 '이 내역 보기' 버튼", await drill.count() == 1)

        # 월평균에서 진행 중인 당월 제외(1-2)
        avg = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const b = A.dataBounds(st.rows);
          const { from, to } = A.periodRange(st.period, b, st.custom);
          const rows = A.filterRange(st.rows, from, to);
          const av = A.monthlyAverage(rows);
          const all = new Set(rows.map(r => r.date.slice(0, 7))).size;
          const total = A.expensesOnly(rows).reduce((s, r) => s + r.amount, 0);
          return { avg: av.avg, months: av.months, partial: av.partial, all, naive: total / all, total };
        }""")
        check("월평균이 진행 중인 당월을 뺐음(12개월 선택 시 11개월 기준)", avg["partial"] is True and avg["months"] == avg["all"] - 1, avg)
        hero_avg = won_of(await page.inner_text(".hero__meta"))
        check("히어로 월평균 = 마감된 달 기준 값", abs(hero_avg - round(avg["avg"])) <= 1, (hero_avg, round(avg["avg"])))
        check("당월 포함 월평균이 단순 평균과 다름(보정이 실제로 걸림)", round(avg["avg"]) != round(avg["naive"]), (round(avg["avg"]), round(avg["naive"])))
        await page.screenshot(path=f"{OUT}/mobile-home.png", full_page=True)
        await shot(page, '.card:has(.pace)', f"{OUT}/mobile-home-pace.png")
        await shot(page, '.card:has(.layer-insight)', f"{OUT}/mobile-home-layers.png")
        await shot(page, '.card:has(.kid-badge)', f"{OUT}/mobile-home-kids.png")

        # 1개월만 고르면 당월 그대로 (예외 조건)
        await page.click('[data-period="M1"]')
        await page.wait_for_timeout(400)
        m1 = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const b = A.dataBounds(st.rows);
          const { from, to } = A.periodRange(st.period, b, st.custom);
          const rows = A.filterRange(st.rows, from, to);
          const av = A.monthlyAverage(rows);
          return { avg: av.avg, months: av.months, partial: av.partial };
        }""")
        check("1개월 선택 시엔 당월을 빼지 않음", m1["partial"] is False and m1["months"] == 1, m1)
        await page.click('[data-period="ALL"]')
        await page.wait_for_timeout(350)

        # ---- 드릴다운(월) ----
        sel_month = await page.locator(".chart__detail .m").inner_text()
        await drill.click()
        await page.wait_for_timeout(400)
        check("월 드릴다운 → 내역 탭 이동", await page.locator('.tabbar__btn.is-active[data-tab="list"]').count() == 1)
        month_sel = await page.locator('select[data-filter="month"]').input_value()
        check("월 드릴다운 → 해당 월 필터 자동 적용", bool(month_sel) and sel_month.replace("년 ", "-").replace("월", "").strip() == month_sel, (sel_month, month_sel))
        lis = await page.evaluate("window.__ledger.list()")
        check("월 드릴다운 결과에 그 달 기록만", lis["shown"] > 0, lis["shown"])
        await page.screenshot(path=f"{OUT}/mobile-list-month.png", full_page=True)

        print("\n== [작업4-1] 입력자별 비중 이동 / [작업2-1] 생활 그룹 ==")
        view_list = await page.inner_text("#view")
        check("내역 탭에 입력자별 비중 카드", "입력자별 비중" in view_list)
        # 검색어를 넣으면 전체 다시 그리지 않고 입력자별 비중·필터 초기화만 바로 갱신된다(v1.5.0)
        writers_before = await page.inner_text("#writerCardBody")
        await page.locator("[data-search]").fill("이마트")
        await page.wait_for_timeout(500)
        writers_after = await page.inner_text("#writerCardBody")
        check("검색어를 넣으면 입력자별 비중도 바로 갱신", writers_before != writers_after, (writers_before[:30].replace("\n", " "), writers_after[:30].replace("\n", " ")))
        check("검색어가 있으면 필터 초기화 버튼이 보임", await page.locator("#btnFilterReset").is_visible())
        await page.locator("[data-search]").fill("")
        await page.wait_for_timeout(400)
        writers_clear = await page.inner_text("#writerCardBody")
        check("검색어를 지우면 입력자별 비중도 원래대로", writers_clear == writers_before, writers_clear[:30].replace("\n", " "))
        # 필터가 하나도 없으면 초기화 버튼은 숨는다
        await page.locator("#btnFilterReset").click()
        await page.wait_for_timeout(400)
        check("필터를 모두 지우면 초기화 버튼이 숨음", await page.locator("#btnFilterReset").is_hidden())
        await shot(page, '.card:has-text("입력자별 비중")', f"{OUT}/mobile-list-writers.png")
        y_writer = (await page.locator("h2:has-text('입력자별 비중')").bounding_box())["y"]
        y_data = (await page.locator("h2:has-text('데이터 관리')").bounding_box())["y"]
        check("입력자별 비중이 데이터 관리 위에 있음", y_writer < y_data, (round(y_writer), round(y_data)))
        await page.screenshot(path=f"{OUT}/mobile-list.png", full_page=True)

        print("\n== [작업2] 패턴 ==")
        await tab(page, "home")
        await page.click('[data-period="ALL"]')
        await page.wait_for_timeout(300)
        await tab(page, "pattern")
        ptxt = await page.inner_text("#view")
        check("패턴: 편의 비용 카드", "편의 비용" in ptxt and "시간 구매비" in ptxt)
        conv_pct = pct_of(await page.inner_text(".result.conv .result__big"))
        calc = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const b = A.dataBounds(st.rows);
          const { from, to } = A.periodRange(st.period, b, st.custom);
          const G = A.groupSum(A.expensesOnly(A.filterRange(st.rows, from, to)), A.householdGroup);
          const t = (n) => (G.find(g => g.name === n) || { total: 0 }).total;
          return { dining: t('외식·배달·카페'), grocery: t('장보기·생필품') };
        }""")
        exp = round(calc["dining"] / (calc["dining"] + calc["grocery"]) * 100)
        check("편의 비용 % = 외식/(장보기+외식)", conv_pct is not None and abs(conv_pct - exp) <= 1, (conv_pct, exp))

        # 카테고리 월평균·연도별 비교도 마감 달 기준(v1.5.0)
        mavg = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const b = A.dataBounds(st.rows);
          const { from, to } = A.periodRange(st.period, b, st.custom);
          const rows = A.filterRange(st.rows, from, to);
          const av = A.avgScope(rows);
          const cats = A.categoryStats(rows, av.months || 1, { mode: 'clean', from, to });
          const cur = A.openMonth();
          const c0 = cats[0];
          const expAvg = rows.filter(r => r.type !== '수입' && A.householdGroup(r) === c0.name && r.date.slice(0, 7) !== cur)
            .reduce((s, r) => s + r.amount, 0) / av.months;
          const yoy = A.yoyStats(rows);
          return { name: c0.name, got: c0.monthlyAvg, exp: expAvg, avgMonths: av.months, partial: av.partial, yoyPartial: yoy ? yoy.partial : null };
        }""")
        check("카테고리 월평균이 마감 달 기준", mavg["partial"] is True and abs(mavg["got"] - mavg["exp"]) <= 1, mavg)
        # 연도별 비교 — 진행 중인 당월을 빼는지(합성 2개년 자료로 확인; 샘플은 1년치)
        yoy = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const U = await import(new URL('js/util.js', document.baseURI).href);
          const cur = A.openMonth();
          const py = String(Number(cur.slice(0, 4)) - 1);
          const mk = (d, amt) => ({ date: d, type: '지출', category: '식비', memo: '김밥', amount: amt, subject: '우리', writer: '나' });
          const rows = [mk(py + '-03-10', 500000), mk(py + '-04-10', 500000),
                        mk(U.addMonths(cur, -1) + '-10', 800000), mk(cur + '-01', 300000)];
          const y = A.yoyStats(rows);
          return y ? { prev: y.prevYear, now: y.nowYear, prevMonths: y.prevMonths, nowMonths: y.nowMonths, partial: y.partial } : null;
        }""")
        check("연도별 비교가 진행 중인 당월을 뺨(2개년 합성 자료)",
              bool(yoy) and yoy["partial"] is True and yoy["nowMonths"] == 1, yoy)

        tog = page.locator('[data-act="varonly-toggle"]')
        check("변동비만 보기 토글 기본 ON", await tog.get_attribute("aria-pressed") == "true")
        note_before = await page.locator(".card__note", has_text="고정·비정기").first.inner_text()
        await tog.click()
        await page.wait_for_timeout(300)
        check("토글 끄면 aria-pressed=false", await tog.get_attribute("aria-pressed") == "false")
        note_after = await page.locator(".card__note", has_text="모든 지출").first.inner_text()
        check("토글에 따라 안내 문구가 바뀜", note_before != note_after, (note_before[:24], note_after[:24]))
        await tog.click()
        await page.wait_for_timeout(300)
        check("토글 다시 켜짐(기본 ON 유지)", await tog.get_attribute("aria-pressed") == "true")

        # 생활 그룹 10개 & 카페·커피
        await page.click('[data-catmode="clean"]')
        await page.wait_for_timeout(350)
        ctxt = await page.inner_text("#view")
        check("피클 정리 안내가 10개 생활 그룹", "10개 생활 그룹" in ctxt)
        groups = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const b = A.dataBounds(st.rows);
          const { from, to } = A.periodRange(st.period, b, st.custom);
          const G = A.groupSum(A.expensesOnly(A.filterRange(st.rows, from, to)), A.householdGroup);
          return G.map(g => g.name);
        }""")
        check("생활 그룹이 HOUSEHOLD_GROUPS 10개 안에서만 나옴", set(groups) <= set([
            '주거·관리비', '고정·보험·통신', '장보기·생필품', '외식·배달·카페', '아이 교육·돌봄',
            '의료·건강', '교통·차량', '의류·미용·생활', '여행·여가', '가전·경조사·기타']), groups)
        check("고정·보험·통신 그룹에 보험·구독이 모임", "고정·보험·통신" in groups)
        cls = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const g = (cat, memo) => A.householdGroup({ category: cat, memo });
          return {
            samgyeop: g('생필품', '삼겹살'),
            banchan: g('생필품', '남성시장 반찬'),
            baemin: g('식비', '배민 치킨'),
            coupang: g('생필품', '쿠팡 선풍기'),
            insurance: g('건강', '현대해상 보험료'),
            gemini: g('기타', '제미나이 구독'),
            event: g('기타', '경조사 축의금'),
            airstar: g('생필품', '오아시스 장보기'),
            coupangEats: g('식비', '쿠팡이츠 치킨'),
            electric: g('기타', '한전 전기요금'),
            water: g('기타', '수도요금'),
            ev: g('기타', '전기차 충전'),
            branches: [A.brandRoot('쿠팡이츠 배달'), A.brandRoot('쿠팡 장보기'), A.brandRoot('머리 자르기'), A.brandRoot('넷플릭스')],
          };
        }""")
        check("생필품 삼겹살 → 장보기", cls["samgyeop"] == "장보기·생필품", cls["samgyeop"])
        check("생필품 반찬 → 장보기(외식 아님)", cls["banchan"] == "장보기·생필품", cls["banchan"])
        check("식비 배민 → 외식·배달·카페", cls["baemin"] == "외식·배달·카페", cls["baemin"])
        check("생필품 쿠팡 선풍기 → 가전·경조사·기타", cls["coupang"] == "가전·경조사·기타", cls["coupang"])
        check("건강 현대해상 → 고정·보험·통신", cls["insurance"] == "고정·보험·통신", cls["insurance"])
        check("기타 제미나이 구독 → 고정·보험·통신", cls["gemini"] == "고정·보험·통신", cls["gemini"])
        check("기타 경조사 → 가전·경조사·기타", cls["event"] == "가전·경조사·기타", cls["event"])
        check("오아시스 장보기 → 장보기·생필품", cls["airstar"] == "장보기·생필품", cls["airstar"])
        check("쿠팡이츠 → 외식·배달·카페", cls["coupangEats"] == "외식·배달·카페", cls["coupangEats"])
        check("전기요금·수도요금 → 주거·관리비", cls["electric"] == "주거·관리비" and cls["water"] == "주거·관리비", (cls["electric"], cls["water"]))
        check("전기차 충전은 주거·관리비로 새지 않음", cls["ev"] != "주거·관리비", cls["ev"])
        check("반복 지출 브랜드: 쿠팡이츠/쿠팡이 따로, 미용·이발 규칙 유지",
              cls["branches"] == ["쿠팡이츠", "쿠팡", "미용·이발", None], cls["branches"])

        # 카페·커피 통합
        await page.click('[data-act="rec-more"]')
        await page.wait_for_timeout(350)
        cafe = page.locator(".rec-item", has=page.locator(".rec__memo", has_text="카페·커피"))
        check("반복 지출에 '카페·커피' 통합 항목", await cafe.count() >= 1, await page.locator(".rec-item").count())
        if await cafe.count():
            await cafe.first.locator("button.rec__row").click()
            await page.wait_for_timeout(350)
            panel = await page.inner_text(".rec-item.is-open .rec__panel")
            check("펼치면 '브랜드별' 비중", "브랜드별" in panel, panel[:60].replace("\n", " "))
            check("브랜드별 children에 스타벅스·메가커피", ("스타벅스" in panel) and ("메가커피" in panel), panel[:120].replace("\n", " "))
            await page.screenshot(path=f"{OUT}/mobile-pattern-cafe.png", full_page=True)
            await shot(page, '.rec-item.is-open', f"{OUT}/mobile-pattern-cafe-row.png")
            await cafe.first.locator("button.rec__row").click()
            await page.wait_for_timeout(250)

        # 1개월 → 최근 6개월 안내
        await page.click('[data-period="M1"]')
        await page.wait_for_timeout(400)
        m1txt = await page.inner_text("#view")
        check("1개월 선택 시 반복 지출은 최근 6개월 기준 안내", "최근 6개월" in m1txt)
        await page.click('[data-period="ALL"]')
        await page.wait_for_timeout(350)

        # 카테고리 → 이 내역 보기
        cat = page.locator(".cat", has_text="외식·배달·카페").first
        await cat.click()
        await page.wait_for_timeout(300)
        drill_cat = page.locator('[data-drill="cat"]')
        check("카테고리 상세에 '이 내역 보기' 버튼", await drill_cat.count() == 1)
        await page.screenshot(path=f"{OUT}/mobile-pattern.png", full_page=True)
        await shot(page, '.card:has(.result.conv)', f"{OUT}/mobile-pattern-convenience.png")
        await shot(page, '.card:has([data-act="varonly-toggle"])', f"{OUT}/mobile-pattern-toggle.png")
        exp_cat = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const b = A.dataBounds(st.rows);
          const { from, to } = A.periodRange(st.period, b, st.custom);
          return A.filterRange(st.rows, from, to).filter(r => r.type !== '수입' && A.householdGroup(r) === '외식·배달·카페').length;
        }""")
        await drill_cat.click()
        await page.wait_for_timeout(400)
        gsel = await page.locator('select[data-filter="group"]').input_value()
        check("카테고리 드릴다운 → 생활 그룹 필터 적용", gsel == "외식·배달·카페", gsel)
        lis2 = await page.evaluate("window.__ledger.list()")
        check("드릴다운 건수가 그 그룹 건수와 같음", lis2["shown"] == exp_cat, (lis2["shown"], exp_cat))
        check("드릴다운 후 내역 탭", await page.locator('.tabbar__btn.is-active[data-tab="list"]').count() == 1)
        await page.screenshot(path=f"{OUT}/mobile-list-group.png", full_page=True)
        await shot(page, '.filters', f"{OUT}/mobile-list-filter.png")

        print("\n== [작업3·1] 진단 ==")
        await tab(page, "diagnosis")
        dflt = await page.evaluate("window.__ledger.state.bench")
        check("기본 소비지표가 '내 목표 기준'(v1.5.0)", dflt == "preschool", dflt)
        check("진단 화면이 처음부터 '내 목표 기준'을 보여 줌", await page.locator('[data-bench="preschool"].is-active').count() == 1)
        await page.click('[data-bench="preschool"]')
        await page.wait_for_timeout(350)
        dsub = await page.inner_text(".result__sub")
        check("내 목표 기준 합계 350만 원", "3,500,000" in dsub, dsub.replace("\n", " "))
        bDivs = await page.locator(".bench__row").count()
        check("내 목표 기준 8개 항목", bDivs == 8, bDivs)
        bn = await page.evaluate("window.__ledger.bench()")
        check("비교 기간이 직전 마감 달까지(2026-11)", bn["to"] == "2026-11", (bn["from"], bn["to"], bn["span"]))
        check("진행 중인 당월을 빼고 비교(기록이 12개월이면 마감 11개월)", bn["span"] >= 11 and bn["partial"] is True, bn["span"])
        check("보험료는 비교에서 분리", bn["excluded"] > 0, bn["excluded"])
        ssum = sum(r["ours"] for r in bn["rows"])
        check("항목 합계 = 비교 총액(보험 미포함)", abs(ssum - bn["oursTotal"]) <= len(bn["rows"]), (ssum, bn["oursTotal"]))
        check("보건 항목에 보험료가 섞이지 않음", all(not (r["name"] == "보건" and r["ours"] >= bn["excluded"] * 0.9 and r["ours"] > 0) for r in bn["rows"]), bn["rows"])
        dtxt = await page.inner_text("#view")
        check("보험 분리 안내 문구", "보험료" in dtxt and "비교에서 뺐어요" in dtxt)
        gro = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const cmp = A.benchmarkCompare(st.rows, 12, 'all4');
          const g = cmp.rows.find(r => r.id === 'grocery');
          const b = A.closedBounds(st.rows);
          const { from, to } = A.periodRange('Y1', b);
          const rows = A.filterRange(st.rows, from, to);
          const expected = rows.filter(r => r.type !== '수입' && (r.category === '생필품' || r.category === '편의점'))
            .reduce((s, r) => s + r.amount, 0) / cmp.span;
          return { ours: g.ours, expected };
        }""")
        check("식료품 항목에 생필품+편의점이 반영", abs(gro["ours"] - gro["expected"]) <= 1, gro)

        # 내 목표 기준은 구성된 생활 그룹으로 항목을 매긴다 (v1.5.0)
        pmap = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const cmp = A.benchmarkCompare(st.rows, 12, 'preschool');
          const cb = A.closedBounds(st.rows);
          const { from, to } = A.periodRange('Y1', cb);
          const rows = A.filterRange(st.rows, from, to).filter(r => r.type !== '수입' && !A.isBenchExcluded(r));
          const G = {};
          for (const r of rows) { const g = A.householdGroup(r); G[g] = (G[g] || 0) + r.amount; }
          const ours = (id) => cmp.rows.find(r => r.id === id).ours;
          return { food: ours('food'), foodExp: (G['외식·배달·카페'] || 0) / cmp.span,
                   grocery: ours('grocery'), groceryExp: (G['장보기·생필품'] || 0) / cmp.span,
                   sumRows: Math.round(cmp.rows.reduce((s, r) => s + r.ours, 0)), total: Math.round(cmp.oursTotal) };
        }""")
        check("내 목표 기준 항목이 생활 그룹으로 묶임(외식·배달·카페)", abs(pmap["food"] - pmap["foodExp"]) <= 1, pmap)
        check("내 목표 기준 장보기 항목도 생활 그룹과 일치", abs(pmap["grocery"] - pmap["groceryExp"]) <= 1, pmap)
        check("내 목표 기준 항목 합계 = 비교 총액", abs(pmap["sumRows"] - pmap["total"]) <= len(bn["rows"]), (pmap["sumRows"], pmap["total"]))

        # 월별 남는 돈 — 소득 입력 후 남는 돈 계산
        await page.locator("[data-mi-income]").fill("500")
        await page.wait_for_timeout(700)
        left = won_of(await page.inner_text("#mi-left"))
        spent = await page.evaluate("window.__ledger.range().spent")
        check("월별 남는 돈 = 500만 − 그 달 지출", left == 5000000 - spent, (left, spent))
        await page.screenshot(path=f"{OUT}/mobile-diagnosis.png", full_page=True)
        await shot(page, '.card.mi', f"{OUT}/mobile-diagnosis-balance.png")
        await shot(page, '.card:has(.bench-list)', f"{OUT}/mobile-diagnosis-bench.png")

        # 변동비만 보기 토글 유지(재방문)
        await page.reload(wait_until="load")
        await page.wait_for_timeout(900)
        await tab(page, "pattern")
        check("새로 열어도 변동비만 보기 기본 ON 유지", await page.locator('[data-act="varonly-toggle"]').get_attribute("aria-pressed") == "true")

        print("\n== [작업1-1] 수입이 지출로 더해지지 않는지 (CSV) ==")
        ctx2 = await browser.new_context(viewport={"width": 390, "height": 844})
        page2 = await ctx2.new_page()
        attach(page2, console)
        csv = ("날짜,입금/출금,입력자,주체,카테고리,지불 방식,메모,금액\n"
               "2026-11-01,출금,나,우리,식비,카드,점심,12000\n"
               "2026-11-02,출금,나,우리,생필품,카드,장보기,35000\n"
               "2026-11-05,입금,나,우리,수입,계좌,월급,5000000\n")
        f = tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8")
        f.write(csv); f.close()
        await page2.goto(BASE, wait_until="load")
        await page2.wait_for_timeout(600)
        await page2.set_input_files("#csvInput", f.name)
        await page2.wait_for_timeout(1200)
        await tab(page2, "diagnosis")
        await page2.locator("[data-mi-income]").fill("500")
        await page2.wait_for_timeout(700)
        mi_spend = won_of(await page2.inner_text("#mi-spend"))
        check("진단 카드 지출 = 47,000원(수입 5,000,000 제외)", mi_spend == 47000, mi_spend)
        row_txt = await page2.inner_text(".mi-table")
        check("월별 표 지출 칸도 수입 제외", "5,047,000" not in row_txt and "4.7만" in row_txt, row_txt.replace("\n", " / ")[:160])
        left2 = won_of(await page2.inner_text("#mi-left"))
        check("남는 돈 = 4,953,000원", left2 == 4953000, left2)
        await page2.screenshot(path=f"{OUT}/mobile-diagnosis-income.png", full_page=True)
        os.unlink(f.name)

        print("\n== [v1.5.0] 예전 '지출'로 저장한 입금 행 바로잡기 ==")
        ctx3 = await browser.new_context(viewport={"width": 390, "height": 844})
        page3 = await ctx3.new_page()
        attach(page3, console)
        head = "날짜,입금/출금,입력자,주체,카테고리,지불 방식,메모,금액\n"
        fa = tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8")
        fa.write(head + "2026-11-05,출금,나,우리,기타,계좌,월급,5000000\n"); fa.close()
        fb = tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8")
        fb.write(head + "2026-11-05,입금,나,우리,기타,계좌,월급,5000000\n"); fb.close()
        await page3.goto(BASE, wait_until="load")
        await page3.wait_for_timeout(600)
        await page3.set_input_files("#csvInput", fa.name)
        await page3.wait_for_timeout(1200)
        n1 = await page3.evaluate("window.__ledger.state.rows.length")
        await page3.set_input_files("#csvInput", fb.name)
        await page3.wait_for_timeout(1400)
        fix = await page3.evaluate("({ n: window.__ledger.state.rows.length, types: window.__ledger.state.rows.map(r => r.type), base: window.__ledger.state.rows.map(r => !!r.base) })")
        check("입금을 다시 올리면 지출 행을 수입으로 바로잡고 중복을 만들지 않음", n1 == 1 and fix["n"] == 1 and fix["types"] == ["수입"], (n1, fix))
        check("바로잡은 행에 교차 중복 검사용 base 키가 붙음", fix["base"] == [True], fix)

        # 2개년 자료를 올려 연도별 카드가 당월을 빼고 계산한다는 안내를 보여 주는지
        f3 = tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8")
        f3.write(head + "2025-11-05,출금,나,우리,식비,카드,김밥,300000\n"
                       "2025-12-05,출금,나,우리,식비,카드,김밥,320000\n"
                       "2026-11-05,출금,나,우리,식비,카드,김밥,280000\n"
                       "2026-12-05,출금,나,우리,식비,카드,김밥,260000\n")
        f3.close()
        await page3.set_input_files("#csvInput", f3.name)
        await page3.wait_for_timeout(1600)
        await page3.click('[data-tab="pattern"]')
        await page3.wait_for_timeout(600)
        p3txt = await page3.inner_text("#view")
        check("연도별 카드가 뜨고 당월을 뺐다고 안내", "연도별" in p3txt and "이번 달은 빼고" in p3txt,
              p3txt[:120].replace("\n", " "))
        await page3.screenshot(path=f"{OUT}/mobile-pattern-yoy-2y.png", full_page=True)
        os.unlink(f3.name)
        os.unlink(fa.name); os.unlink(fb.name)

        print("\n== 그 밖의 흐름 = 기간 지정·줄은 화면 =")
        await page.click('[data-tab="home"]')
        await page.wait_for_timeout(300)
        await page.click('[data-period="CUSTOM"]')
        await page.wait_for_timeout(400)
        check("기간 지정 선택 시 시작~끝 달 선택기", await page.locator('[data-range="from"]').count() == 1)
        await page.select_option('[data-range="from"]', "2026-03")
        await page.wait_for_timeout(400)
        await page.select_option('[data-range="to"]', "2026-06")
        await page.wait_for_timeout(500)
        custom = await page.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const b = A.dataBounds(st.rows);
          const { from, to } = A.periodRange(st.period, b, st.custom);
          const rows = A.expensesOnly(A.filterRange(st.rows, from, to));
          return { from, to, total: rows.reduce((s, r) => s + r.amount, 0) };
        }""")
        check("기간 지정 2026.03–2026.06 총지출 일치", custom["from"] == "2026-03" and custom["to"] == "2026-06"
              and won_of(await page.inner_text(".hero__amount")) == custom["total"], custom)
        check("기간 지정에는 페이스 카드가 뜨지 않음(당월 미포함)", await page.locator(".pace").count() == 0)
        await tab(page, "pattern")
        await page.wait_for_timeout(300)
        rec = await page.evaluate("window.__ledger.rec()")
        check("반복 지출이 고른 기간만 반영", all(r["last"][:7] <= "2026-06" for r in rec), [r["last"] for r in rec][:3])
        await page.click('[data-period="ALL"]')
        await page.wait_for_timeout(300)

        nctx = await browser.new_context(viewport={"width": 360, "height": 740})
        np_ = await nctx.new_page()
        attach(np_, console)
        await open_demo(np_)
        wide = []
        for t in ("home", "pattern", "diagnosis", "list"):
            await tab(np_, t)
            over = await np_.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
            if over:
                wide.append(t)
        check("360px 폭에서 가로 스크롤 없음(전 탭)", not wide, wide)

        print("\n== 콘솔 ==")
        bad = [c for c in console if c[0] in ("error", "pageerror", "requestfailed")]
        warn = [c for c in console if c[0] == "warning"]
        check("콘솔 에러·페이지 에러·요청 실패 0건", not bad, bad[:5])
        check("콘솔 경고 0건", not warn, warn[:5])

        # ================= 데스크톱 1280×800 =================
        print("\n== 데스크톱 1280×800 ==")
        dctx = await browser.new_context(viewport={"width": 1280, "height": 800})
        dp = await dctx.new_page()
        dc = []
        attach(dp, dc)
        await open_demo(dp)
        await dp.wait_for_timeout(400)
        box = await dp.locator(".app").bounding_box()
        check("데스크톱에서 앱 폭이 480px로 중앙 정렬", abs(box["width"] - 480) < 2 and box["x"] > 300, box)
        await dp.screenshot(path=f"{OUT}/desktop-home.png", full_page=True)
        await tab(dp, "pattern")
        await dp.screenshot(path=f"{OUT}/desktop-pattern.png", full_page=True)
        await tab(dp, "diagnosis")
        await dp.screenshot(path=f"{OUT}/desktop-diagnosis.png", full_page=True)
        await tab(dp, "list")
        await dp.screenshot(path=f"{OUT}/desktop-list.png", full_page=True)
        hscroll = await dp.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
        check("데스크톱 가로 스크롤 없음", not hscroll)
        bad2 = [c for c in dc if c[0] in ("error", "pageerror", "requestfailed")]
        check("데스크톱 콘솔 에러 0건", not bad2, bad2[:3])

        await browser.close()

    print("\n===== 결과:", "전부 통과" if not fails else f"{len(fails)}건 실패", "=====")
    for f_ in fails:
        print("  -", f_)
    sys.exit(1 if fails else 0)


asyncio.run(main())
