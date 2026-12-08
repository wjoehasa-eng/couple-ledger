"""실제 원자료(BuBoo.csv)로 분류·계산 엔진만 검사한다 — 읽기 전용, 스크린샷 없음.
   사용자의 가계부 기록을 바꾸지 않는다(임시 브라우저 프로필에만 올려 본다).
    python3 test/realdata_check.py /workspace/downloads/BuBoo.csv
"""
import asyncio, threading, functools, json, sys, collections
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.async_api import async_playwright

ROOT = "/workspace/work/couple-ledger"
PORT = 8825
CSV = sys.argv[1] if len(sys.argv) > 1 else "/workspace/downloads/BuBoo.csv"


class Q(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


async def main():
    h = functools.partial(Q, directory=ROOT)
    threading.Thread(target=lambda: ThreadingHTTPServer(("127.0.0.1", PORT), h).serve_forever(), daemon=True).start()
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
        pg.on("console", lambda m: errs.append((m.type, m.text[:300])) if m.type == "error" else None)
        await pg.goto(f"http://127.0.0.1:{PORT}/", wait_until="load")
        await pg.wait_for_timeout(600)
        await pg.set_input_files("#csvInput", CSV)
        await pg.wait_for_timeout(2500)

        out = await pg.evaluate("""async () => {
          const A = await import(new URL('js/analytics.js', document.baseURI).href);
          const st = window.__ledger.state;
          const rows = st.rows.filter(r => r.type !== '수입');
          const income = st.rows.length - rows.length;
          const map = {};
          for (const r of rows) {
            const g = A.householdGroup(r);
            map[r.category] = map[r.category] || {};
            map[r.category][g] = (map[r.category][g] || 0) + 1;
          }
          const groups = {};
          for (const r of rows) groups[A.householdGroup(r)] = (groups[A.householdGroup(r)] || 0) + 1;
          const lay = A.layerStats(st.rows, 400000);
          const av = A.monthlyAverage(st.rows);
          const cb = A.closedBounds(st.rows);
          const benchP = A.benchmarkCompare(st.rows, 12, 'preschool');
          const benchA = A.benchmarkCompare(st.rows, 12, 'all4');
          const bean = rows.filter(r => /삼겹|반찬/.test(r.memo)).map(r => A.householdGroup(r));
          const ins = rows.filter(r => /현대해상|미래에셋|보험/.test(r.memo)).map(r => [r.category, A.householdGroup(r)]);
          const deliv = rows.filter(r => /배민|쿠팡이츠|요기요/.test(r.memo)).map(r => A.householdGroup(r));
          const yoy = A.yoyStats(st.rows);
          const pc = A.benchmarkCompare(st.rows, 12, 'preschool');
          const pSum = Math.round(pc.rows.reduce((s, r) => s + r.ours, 0));
          const cafe = rows.filter(r => /쿠팡이츠/.test(r.memo)).map(r => A.brandRoot(r.memo));
          return {
            total: st.rows.length, income, groups, map, lay: { fixed: lay.fixed, variable: lay.variable, irregular: lay.irregular, total: lay.total },
            avg: av.avg, avgMonths: av.months, partial: av.partial,
            bounds: A.dataBounds(st.rows), closed: cb,
            p: { from: benchP.from, to: benchP.to, span: benchP.span, ours: Math.round(benchP.oursTotal), excluded: Math.round(benchP.excludedMonthly), std: benchP.stdTotal },
            a: { from: benchA.from, to: benchA.to, span: benchA.span, ours: Math.round(benchA.oursTotal), excluded: Math.round(benchA.excludedMonthly), std: benchA.stdTotal },
            bean, ins, deliv,
            pSum, pOurs: Math.round(pc.oursTotal), pFood: Math.round(pc.rows.find(r => r.id === 'food').ours),
            yoy: yoy ? { prev: yoy.prevYear, now: yoy.nowYear, prevMonths: yoy.prevMonths, nowMonths: yoy.nowMonths, partial: yoy.partial } : null,
            cafe,
          };
        }""")

        print(json.dumps({k: out[k] for k in ("total", "income", "bounds", "closed", "avg", "avgMonths", "partial", "lay", "p", "a", "pSum", "pOurs", "pFood", "yoy")},
                         ensure_ascii=False, indent=1))
        print("\n카테고리 → 생활 그룹(건수):")
        for cat, m in sorted(out["map"].items(), key=lambda x: -sum(x[1].values())):
            print(" ", cat, "→", ", ".join(f"{g} {n}" for g, n in sorted(m.items(), key=lambda y: -y[1])))
        print("\n그룹별 건수:", out["groups"])
        print("삼겹/반찬 →", collections.Counter(out["bean"]))
        print("보험 메모 →", collections.Counter(tuple(x) for x in out["ins"]))
        print("배달 메모 →", collections.Counter(out["deliv"]))
        print("쿠팡이츠 메모 → 반복 브랜드:", collections.Counter(out["cafe"]))
        print("에러:", errs)
        await b.close()


asyncio.run(main())
