"""구글폼 응답 엑셀(survey/응답.xlsx)을 읽어 웹 리포트(report.html)를 만든다.

쓰는 법 (저장소 맨 위 폴더에서):
    python survey/make_report.py
    python survey/make_report.py 다른파일.xlsx      # 엑셀 경로를 바꿀 때

추가 설치 없이 파이썬 기본 기능만 쓴다. (xlsx는 XML 파일을 묶은 zip이라 직접 읽는다.)
"""

import html
import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
XLSX = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "survey" / "응답.xlsx"
OUT = ROOT / "report.html"

# 응답이 가상인지 실제인지. 실제 설문 결과로 다시 만들 때 False로 바꾼다.
SIMULATED = True

Q = {
    1: ("평소 운동 빈도", "one", ["거의 안 한다", "한 달에 1~3번", "일주일에 1~2번", "일주일에 3번 이상"]),
    2: ("제주 여행에서 운동해 본 적", "one", ["해 봤다", "하고 싶었지만 못 했다", "생각해 본 적 없다", "아직 제주에 가 본 적 없다"]),
    3: ("운동을 망설이게 하는 이유 (여러 개)", "many", [
        "운동복과 운동화를 챙겨 가기 번거롭다", "운동 후 씻을 곳이 없다",
        "체크아웃 후나 이동 중에 짐을 맡길 곳이 없다", "어디서 달리거나 걸어야 할지 모르겠다",
        "날씨와 바람이 걱정된다", "혼자 하기 불안하다", "여행 일정이 빠듯하다"]),
    4: ("가장 큰 걸림돌 하나", "one", [
        "운동복과 운동화를 챙겨 가기 번거롭다", "운동 후 씻을 곳이 없다",
        "체크아웃 후나 이동 중에 짐을 맡길 곳이 없다", "어디서 달리거나 걸어야 할지 모르겠다",
        "날씨와 바람이 걱정된다", "혼자 하기 불안하다", "여행 일정이 빠듯하다"]),
    5: ("서비스 이용 의향 (1~5점)", "scale", ["1", "2", "3", "4", "5"]),
    6: ("1회 이용권에 낼 수 있는 금액", "one", [
        "1만 원 미만", "1만 원 ~ 1만 5천 원", "1만 5천 원 ~ 2만 원", "2만 원 이상", "돈을 내고 쓰지는 않겠다"]),
    7: ("가장 끌리는 AI 기능 (최대 2개)", "many", [
        "그날 바람을 등지고 달리도록 출발지와 도착지를 정해 주는 코스",
        "비, 폭염, 강풍이 오면 코스나 일정을 바꿔 주는 기능", "내 체력에 맞춘 거리와 난이도",
        "운동 후 갈 맛집, 카페, 관광지까지 이어 주는 일정", "출발지에 맡긴 짐을 도착지로 옮겨 주는 기능",
        "일출, 일몰, 억새·유채꽃 시기에 맞춘 코스"]),
    8: ("러닝 카드 SNS 공유 의향", "one", [
        "꼭 공유할 것 같다", "마음에 들면 공유할 것 같다", "저장만 하고 공유는 안 할 것 같다", "관심 없다"]),
    9: ("제주에서 해 보고 싶은 활동 (여러 개)", "many", [
        "러닝", "걷기·하이킹 (올레길, 오름, 한라산)", "자전거 (환상자전거길)",
        "해양 활동 (서핑, 스노클링, 패들보드, 카약)", "회복과 휴식 (요가, 사우나, 마사지)"]),
}
NUM = "①②③④⑤⑥⑦⑧"


# ── 엑셀 읽기 ──────────────────────────────────────────────
def read_xlsx(path):
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):
                shared.append("".join(t.text or "" for t in si.iter(f"{{{ns['m']}}}t")))
        sheets = sorted(n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n))
        # 구글 시트에는 빈 "시트1"이 함께 있을 수 있어, 문항 제목('1. ...')이 있는 시트를 고른다.
        for name in sheets:
            rows = sheet_rows(ET.fromstring(z.read(name)), shared, ns)
            if rows and any(re.match(r"\s*1\.", h) for h in rows[0]):
                return rows
    return sheet_rows(ET.fromstring(z.read(sheets[0])), shared, ns) if sheets else []


def sheet_rows(root, shared, ns):
    rows = []
    for row in root.iter(f"{{{ns['m']}}}row"):
        cells = {}
        for c in row.findall("m:c", ns):
            col = col_index(c.get("r"))
            t = c.get("t")
            if t == "inlineStr":
                val = "".join(x.text or "" for x in c.iter(f"{{{ns['m']}}}t"))
            else:
                v = c.find("m:v", ns)
                val = "" if v is None else v.text or ""
                if t == "s":
                    val = shared[int(val)]
            cells[col] = val
        if cells:
            rows.append([cells.get(i, "") for i in range(max(cells) + 1)])
    return rows


def col_index(ref):
    letters = re.match(r"[A-Z]+", ref).group()
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


# ── 집계 ──────────────────────────────────────────────────
def load():
    rows = read_xlsx(XLSX)
    header, body = rows[0], [r for r in rows[1:] if any(x.strip() for x in r)]
    cols = {}
    for i, h in enumerate(header):
        m = re.match(r"\s*(\d+)\.", h)
        if m:
            cols[int(m.group(1))] = i
    missing = [n for n in range(1, 11) if n not in cols]
    if missing:
        sys.exit(f"엑셀 첫 줄에서 {missing}번 문항 열을 찾지 못했어요. 열 제목이 '1. ...'처럼 번호로 시작해야 해요.")
    answers = []
    for r in body:
        r = r + [""] * (len(header) - len(r))
        a = {}
        for n in range(1, 11):
            a[n] = r[cols[n]].strip()
        answers.append(a)
    return answers


def parse_many(cell, options):
    """여러 개 고른 답에서 보기를 찾는다. 보기 글자 안에 쉼표가 있어 쉼표로 자르지 않는다."""
    picked = [o for o in options if o in cell]
    rest = cell
    for o in picked:
        rest = rest.replace(o, "")
    other = rest.strip(" ,")
    return picked, other


def tally(answers):
    out = {}
    for n, (title, kind, opts) in Q.items():
        counts = {o: 0 for o in opts}
        others = []
        for a in answers:
            cell = a[n]
            if kind == "many":
                picked, other = parse_many(cell, opts)
                for o in picked:
                    counts[o] += 1
                if other:
                    others.append(other)
            elif kind == "scale":
                v = cell.split(".")[0]
                if v in counts:
                    counts[v] += 1
            else:
                if cell in counts:
                    counts[cell] += 1
                elif cell:
                    others.append(cell)
        if others:
            counts["기타"] = len(others)
        out[n] = {"title": title, "kind": kind, "counts": counts, "others": others}
    return out


def groups(answers):
    """docs/페르소나.md의 예상 그룹 규칙으로 응답자를 나눈다 (겹칠 수 있음)."""
    o1, o2, o3, o7, o8, o9 = (Q[n][2] for n in (1, 2, 3, 7, 8, 9))
    res = {"A": 0, "B": 0, "C": 0, "D": 0}
    for a in answers:
        p3, _ = parse_many(a[3], o3)
        p7, _ = parse_many(a[7], o7)
        p9, _ = parse_many(a[9], o9)
        if a[1] in o1[2:] and a[2] == o2[1] and set(p3) & set(o3[0:3]):
            res["A"] += 1
        if a[1] in o1[0:2] and set(p3) & set(o3[3:6]):
            res["B"] += 1
        if a[8] in o8[0:2] and o7[5] in p7:
            res["C"] += 1
        if o9[0] not in p9 and (o9[1] in p9 or o9[3] in p9):
            res["D"] += 1
    return res


# ── HTML 만들기 ───────────────────────────────────────────
def pct(x, total):
    return 0 if total == 0 else round(x * 100 / total)


def esc(s):
    return html.escape(str(s))


def bar_chart(n, data, total):
    title, kind, opts = Q[n]
    counts = data["counts"]
    labels = list(counts.keys())
    maxv = max(counts.values()) or 1
    top = max(counts.values())
    unit = "응답자 중 고른 비율" if kind == "many" else "응답 비율"
    rows = []
    for i, label in enumerate(labels):
        v = counts[label]
        p = pct(v, total)
        if kind == "scale":
            name = f"{label}점"
        elif label == "기타":
            name = "기타"
        else:
            name = f"{NUM[i]} {label}"
        w = v * 100 / maxv
        rows.append(
            f'<div class="row"><div class="lab">{esc(name)}</div>'
            f'<div class="track"><div class="bar{" top" if v == top and v > 0 else ""}" style="width:{w:.1f}%" '
            f'tabindex="0" data-tip="{esc(name)}&#10;{v}명 · {p}%" aria-label="{esc(name)}: {v}명, {p}%"></div>'
            f'<span class="val">{p}%</span></div></div>'
        )
    table = "".join(
        f"<tr><td>{esc(r)}</td><td>{counts[r]}</td><td>{pct(counts[r], total)}%</td></tr>" for r in labels
    )
    others = ""
    if data["others"]:
        items = "".join(f"<li>{esc(x)}</li>" for x in data["others"])
        others = f'<details><summary>기타 답변 {len(data["others"])}개</summary><ul class="others">{items}</ul></details>'
    return (
        f'<section class="card" id="q{n}"><h3><span class="qn">{n}</span>{esc(title)}</h3>'
        f'<p class="sub">{unit} · 응답자 {total}명</p>'
        f'<div class="chart">{"".join(rows)}</div>'
        f'<details><summary>표로 보기</summary><table><thead><tr><th>보기</th><th>명</th><th>비율</th></tr></thead>'
        f"<tbody>{table}</tbody></table></details>{others}</section>"
    )


def build(answers):
    total = len(answers)
    t = tally(answers)
    g = groups(answers)

    c5 = t[5]["counts"]
    mean5 = sum(int(k) * v for k, v in c5.items()) / total
    like = c5["4"] + c5["5"]
    c6 = t[6]["counts"]
    pay = total - c6["돈을 내고 쓰지는 않겠다"]
    pay10k = c6["1만 원 ~ 1만 5천 원"] + c6["1만 5천 원 ~ 2만 원"] + c6["2만 원 이상"]
    c8 = t[8]["counts"]
    share = c8["꼭 공유할 것 같다"] + c8["마음에 들면 공유할 것 같다"]
    o3 = Q[3][2]
    gear = sum(1 for a in answers if set(parse_many(a[3], o3)[0]) & set(o3[0:3]))

    def ranked(n, k=2):
        c = {x: v for x, v in t[n]["counts"].items() if x != "기타"}
        return sorted(c.items(), key=lambda kv: -kv[1])[:k]

    r3 = ranked(3)
    r4 = ranked(4, 1)
    r7 = ranked(7)
    r9 = ranked(9, 3)

    if r3[0][1] == r3[1][1]:
        top3 = (f"운동을 망설이는 이유는 <b>{esc(r3[0][0])}</b>, <b>{esc(r3[1][0])}</b> 두 가지가 "
                f"{pct(r3[0][1], total)}%로 공동 1위예요.")
    else:
        top3 = (f"운동을 망설이는 이유 1위는 <b>{esc(r3[0][0])}</b>({pct(r3[0][1], total)}%), "
                f"2위는 <b>{esc(r3[1][0])}</b>({pct(r3[1][1], total)}%)예요.")
    insights = [
        ("문제", top3 + f" 준비물·샤워·짐 보관(①②③) 중 하나라도 고른 사람은 <b>{pct(gear, total)}%</b>예요. "
                 f"가장 큰 걸림돌 하나만 고르게 하면 <b>{esc(r4[0][0])}</b>({pct(r4[0][1], total)}%)가 가장 많아요."),
        ("해결책", f"이용 의향 평균은 <b>{mean5:.1f}점</b>이고, 4~5점을 준 사람이 <b>{pct(like, total)}%</b>예요. "
                   f"돈을 내고 쓰겠다는 사람은 <b>{pct(pay, total)}%</b>, 1만 원 이상 낼 수 있다는 사람은 <b>{pct(pay10k, total)}%</b>예요."),
        ("AI 기능", f"가장 끌리는 AI 기능은 <b>{esc(r7[0][0])}</b>({pct(r7[0][1], total)}%), 다음은 <b>{esc(r7[1][0])}</b>({pct(r7[1][1], total)}%)예요."),
        ("확산", f"러닝 카드를 공유할 것 같다(①·②)는 사람은 <b>{pct(share, total)}%</b>예요."),
        ("활동", "해 보고 싶은 활동은 " + ", ".join(f"<b>{esc(k)}</b>({pct(v, total)}%)" for k, v in r9) + " 순이에요."),
    ]

    gnames = {"A": "짐 때문에 포기한 러너", "B": "혼자가 불안한 입문자", "C": "기록하고 나누는 여행자", "D": "러닝보다 오름과 바다"}
    grows = "".join(
        f"<tr><td>{k}. {gnames[k]}</td><td>{v}명</td><td>{pct(v, total)}%</td></tr>" for k, v in g.items()
    )

    free = [a[10] for a in answers if a[10]]
    free_html = "".join(f"<li>{esc(x)}</li>" for x in free) or "<li>자유 답변이 없어요.</li>"

    tiles = [
        (f"{total}명", "응답자"),
        (f"{mean5:.1f}점", "이용 의향 평균 (5점 만점)"),
        (f"{pct(like, total)}%", "이용 의향 4~5점"),
        (f"{pct(pay, total)}%", "돈을 내고 쓰겠다"),
        (f"{pct(share, total)}%", "러닝 카드 공유 의향"),
    ]
    tiles_html = "".join(f'<div class="tile"><div class="big">{a}</div><div class="cap">{b}</div></div>' for a, b in tiles)

    charts = "".join(bar_chart(n, t[n], total) for n in Q)

    banner = (
        '<div class="warn" role="note"><b>가상 응답이에요.</b> 아래 숫자는 실제 사람이 아니라, '
        '페르소나 그룹(A~D)을 바탕으로 자동으로 만들어 구글폼에 제출한 실습용 응답 50개에서 나왔어요. '
        '기획 판단의 근거로 쓰지 말고, 실제 설문을 받은 뒤 이 리포트를 다시 만들어야 해요.</div>'
        if SIMULATED else ""
    )
    title_tag = "[실습·가상 응답] " if SIMULATED else ""

    return TEMPLATE.format(
        title_tag=title_tag,
        banner=banner,
        total=total,
        tiles=tiles_html,
        insights="".join(f"<li><span class='tag'>{k}</span>{v}</li>" for k, v in insights),
        grows=grows,
        charts=charts,
        free=free_html,
        nfree=len(free),
        source=esc(XLSX.name),
    )


TEMPLATE = """<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title_tag}런스테이션 제주 설문 리포트</title>
<style>
.viz-root {{
  color-scheme: light;
  --bg: #f6f7f9; --surface-1: #ffffff; --line: #e3e6ea;
  --text-primary: #191919; --text-secondary: #666666;
  --series-1: #257de0; --series-1-top: #1a5fae; --track: #eef1f5;
  --brand: #1d3557; --accent: #f47230;
  --warn-bg: #fff4e5; --warn-line: #f2a600;
}}
@media (prefers-color-scheme: dark) {{
  :root:where(:not([data-theme="light"])) .viz-root {{
    color-scheme: dark;
    --bg: #111214; --surface-1: #191919; --line: #2c2f33;
    --text-primary: #efefef; --text-secondary: #9c9c9c;
    --series-1: #338ced; --series-1-top: #6aaaf2; --track: #24272b;
    --brand: #9fb8d9; --accent: #e76624;
    --warn-bg: #2d2412; --warn-line: #d28e05;
  }}
}}
* {{ box-sizing: border-box; }}
body {{ margin: 0; }}
.viz-root {{ background: var(--bg); color: var(--text-primary); min-height: 100vh;
  font-family: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif; line-height: 1.6; }}
.wrap {{ max-width: 920px; margin: 0 auto; padding: 32px 20px 64px; }}
header h1 {{ margin: 0 0 4px; font-size: 26px; color: var(--brand); }}
header p {{ margin: 0; color: var(--text-secondary); }}
.warn {{ margin: 20px 0; padding: 14px 16px; background: var(--warn-bg); border-left: 4px solid var(--warn-line); border-radius: 8px; }}
h2 {{ font-size: 19px; margin: 36px 0 12px; }}
.tiles {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }}
.tile {{ background: var(--surface-1); border: 1px solid var(--line); border-radius: 12px; padding: 16px; }}
.big {{ font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; }}
.cap {{ color: var(--text-secondary); font-size: 14px; }}
.insights {{ list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }}
.insights li {{ background: var(--surface-1); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; }}
.tag {{ display: inline-block; font-size: 12px; font-weight: 700; color: var(--accent); border: 1px solid var(--accent);
  border-radius: 999px; padding: 0 8px; margin-right: 8px; }}
.grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(400px, 1fr)); gap: 16px; }}
@media (max-width: 480px) {{ .grid {{ grid-template-columns: 1fr; }} }}
.card {{ background: var(--surface-1); border: 1px solid var(--line); border-radius: 12px; padding: 18px; }}
.card h3 {{ margin: 0; font-size: 16px; display: flex; gap: 8px; align-items: baseline; }}
.qn {{ color: var(--text-secondary); font-variant-numeric: tabular-nums; }}
.sub {{ margin: 2px 0 12px; color: var(--text-secondary); font-size: 13px; }}
.row {{ margin-bottom: 10px; }}
.lab {{ font-size: 13px; margin-bottom: 3px; }}
.track {{ display: flex; align-items: center; gap: 8px; }}
.bar {{ height: 16px; min-width: 2px; background: var(--series-1); border-radius: 0 4px 4px 0; cursor: default; }}
.bar.top {{ background: var(--series-1-top); }}
.bar:hover, .bar:focus {{ outline: 2px solid var(--text-primary); outline-offset: 2px; }}
.val {{ font-size: 13px; color: var(--text-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }}
details {{ margin-top: 8px; font-size: 13px; }}
summary {{ cursor: pointer; color: var(--text-secondary); }}
table {{ border-collapse: collapse; width: 100%; margin-top: 6px; }}
th, td {{ text-align: left; padding: 4px 6px; border-bottom: 1px solid var(--line); }}
td:nth-child(n+2), th:nth-child(n+2) {{ text-align: right; font-variant-numeric: tabular-nums; }}
.others, .free {{ margin: 6px 0 0; padding-left: 20px; }}
.free li {{ margin-bottom: 6px; }}
#tip {{ position: fixed; pointer-events: none; background: var(--text-primary); color: var(--surface-1);
  font-size: 13px; padding: 6px 10px; border-radius: 6px; white-space: pre-line; opacity: 0; transition: opacity .1s; max-width: 280px; }}
footer {{ margin-top: 40px; color: var(--text-secondary); font-size: 13px; }}
a {{ color: var(--series-1); }}
</style>
</head>
<body>
<div class="viz-root">
<div class="wrap">
<header>
  <h1>런스테이션 제주 설문 리포트</h1>
  <p>제주 여행 중 운동에 대한 사용자 설문 10문항 · 응답자 {total}명</p>
</header>
{banner}

<h2>한눈에 보기</h2>
<div class="tiles">{tiles}</div>

<h2>가설별로 보면</h2>
<ul class="insights">{insights}</ul>

<h2>페르소나 그룹에 해당하는 응답자</h2>
<section class="card">
<p class="sub" style="margin-top:0">docs/페르소나.md의 그룹 규칙으로 나눴어요. 한 사람이 여러 그룹에 들어갈 수도, 어느 그룹에도 안 들어갈 수도 있어요.</p>
<table><thead><tr><th>그룹</th><th>명</th><th>비율</th></tr></thead><tbody>{grows}</tbody></table>
</section>

<h2>문항별 결과</h2>
<div class="grid">{charts}</div>

<h2>10. "이런 게 있으면 좋겠다" 자유 답변 ({nfree}개)</h2>
<section class="card"><ul class="free">{free}</ul></section>

<footer>
  자료: 구글폼 응답 엑셀({source}) · survey/make_report.py로 만든 페이지예요.
  · <a href="./">화면 시안으로 돌아가기</a>
</footer>
</div>
<div id="tip" role="tooltip"></div>
</div>
<script>
(function () {{
  var tip = document.getElementById('tip');
  function show(el, x, y) {{
    tip.textContent = el.getAttribute('data-tip');
    tip.style.opacity = 1;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(x + 12, window.innerWidth - w - 8) + 'px';
    tip.style.top = Math.max(y - h - 12, 8) + 'px';
  }}
  function hide() {{ tip.style.opacity = 0; }}
  document.querySelectorAll('[data-tip]').forEach(function (el) {{
    el.addEventListener('mouseenter', function (e) {{ show(el, e.clientX, e.clientY); }});
    el.addEventListener('mousemove', function (e) {{ show(el, e.clientX, e.clientY); }});
    el.addEventListener('mouseleave', hide);
    el.addEventListener('focus', function () {{ var r = el.getBoundingClientRect(); show(el, r.right, r.top); }});
    el.addEventListener('blur', hide);
  }});
}})();
</script>
</body>
</html>
"""


if __name__ == "__main__":
    if not XLSX.exists():
        sys.exit(f"엑셀 파일이 없어요: {XLSX}\n구글 시트에서 받은 xlsx를 이 위치에 저장한 뒤 다시 실행해 주세요.")
    data = load()
    OUT.write_text(build(data), encoding="utf-8")
    print(f"응답 {len(data)}개로 {OUT.name}을 만들었어요.")
