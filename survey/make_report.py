"""구글폼 응답 엑셀(docs/설문결과.xlsx, 없으면 survey/응답.xlsx)을 읽어 웹 리포트(report.html)를 만든다.

쓰는 법 (저장소 맨 위 폴더에서):
    python survey/make_report.py
    python survey/make_report.py 다른파일.xlsx      # 엑셀 경로를 바꿀 때

추가 설치 없이 파이썬 기본 기능만 쓴다. (xlsx는 XML 파일을 묶은 zip이라 직접 읽는다.)
"""

import html
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
# 기본 입력: docs/설문결과.xlsx (없으면 survey/응답.xlsx)
DEFAULT_XLSX = ROOT / "docs" / "설문결과.xlsx"
if not DEFAULT_XLSX.exists():
    DEFAULT_XLSX = ROOT / "survey" / "응답.xlsx"
XLSX = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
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
    # 응답자 정보 (엑셀에 있을 때만 쓴다)
    11: ("동행", "one", ["혼자", "연인·배우자와 둘이", "친구와", "가족 (아이와 함께)", "가족 (부모님과 함께)", "단체·회사 동료와"]),
    12: ("나이대", "one", ["10대", "20대", "30대", "40대", "50대", "60대 이상"]),
    13: ("제주에서 주로 이동하는 방법", "one", ["렌터카", "버스 등 대중교통", "택시", "자전거·전기자전거", "걸어서"]),
    14: ("사는 곳", "one", ["제주 밖 국내", "제주", "해외"]),
}
PROFILE = (11, 12, 13, 14)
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
        for n in list(range(1, 11)) + list(PROFILE):
            a[n] = r[cols[n]].strip() if n in cols else ""
        answers.append(a)
    PRESENT.update(n for n in PROFILE if n in cols)
    return answers


# 엑셀에 있는 응답자 정보 문항 번호 (load가 채운다)
PRESENT = set()


def questions():
    """리포트에 그릴 문항 번호. 응답자 정보 문항은 엑셀에 있을 때만."""
    return [n for n in Q if n not in PROFILE or n in PRESENT]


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
    for n in questions():
        title, kind, opts = Q[n]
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


def group_members(answers):
    """docs/페르소나.md의 예상 그룹 규칙으로 응답자를 나눈다 (겹칠 수 있음). {그룹: [응답…]}"""
    o1, o2, o3, o7, o8, o9 = (Q[n][2] for n in (1, 2, 3, 7, 8, 9))
    res = {"A": [], "B": [], "C": [], "D": []}
    for a in answers:
        p3, _ = parse_many(a[3], o3)
        p7, _ = parse_many(a[7], o7)
        p9, _ = parse_many(a[9], o9)
        if a[1] in o1[2:] and a[2] == o2[1] and set(p3) & set(o3[0:3]):
            res["A"].append(a)
        if a[1] in o1[0:2] and set(p3) & set(o3[3:6]):
            res["B"].append(a)
        if a[8] in o8[0:2] and o7[5] in p7:
            res["C"].append(a)
        if o9[0] not in p9 and (o9[1] in p9 or o9[3] in p9):
            res["D"].append(a)
    return res


def groups(answers):
    return {k: len(v) for k, v in group_members(answers).items()}


# ── HTML 만들기 ───────────────────────────────────────────
# 문항마다 그래프 모양: bar(가로 막대), donut(원형), column(세로 막대)
CHART = {1: "column", 2: "donut", 3: "bar", 4: "bar", 5: "column", 6: "bar", 7: "bar", 8: "donut", 9: "bar",
         11: "bar", 12: "column", 13: "bar", 14: "donut"}
# 여러 개 고르는 문항과 보기가 많은 문항은 많이 고른 순서로 정렬한다.
SORTED = {3, 4, 7, 9}
# 원형 그래프 조각 색 (categorical 1~5번, 순서 고정)
SLOTS = 5

# 주관식 답변을 묶는 주제와 찾을 낱말 (위에서부터 먼저 맞는 주제에 넣는다)
THEMES = [
    ("외국어 안내", ["영어", "외국어", "번역", "english", "language", "translation"]),
    ("아이·가족", ["아이", "가족", "유모차", "부모", "kid", "child", "family"]),
    ("운동화·장비 대여", ["운동화", "대여", "장비", "사이즈", "빌려", "shoes", "rental", "rent", "gear"]),
    ("샤워·씻을 곳", ["샤워", "씻", "shower", "wash"]),
    ("짐 보관", ["짐", "캐리어", "맡기", "맡길", "보관", "luggage", "bag", "locker", "baggage"]),
    ("함께 달리기·안전", ["같이", "함께", "연결", "무서", "안전", "밤", "together", "group", "safe", "partner"]),
    ("풍경·기록·날씨", ["일출", "일몰", "사진", "카드", "날씨", "바람", "풍경", "sunrise", "sunset", "photo", "weather", "view"]),
    ("코스 추천", ["코스", "초보", "짧은", "걷기", "오름", "길", "course", "route", "trail", "beginner", "path"]),
]


def pct(x, total):
    return 0 if total == 0 else round(x * 100 / total)


def esc(s):
    return html.escape(str(s))


def label_of(n, label):
    """보기 앞에 설문지의 번호(①②…)를 붙인다."""
    kind, opts = Q[n][1], Q[n][2]
    if kind == "scale":
        return f"{label}점"
    if label in opts:
        return f"{NUM[opts.index(label)]} {label}"
    return label


def ordered_items(n, counts):
    items = list(counts.items())
    if n in SORTED:
        items.sort(key=lambda kv: (kv[0] == "기타", -kv[1]))
    return items


def table_html(n, items, total):
    rows = "".join(
        f"<tr><td>{esc(label_of(n, k))}</td><td>{v}</td><td>{pct(v, total)}%</td></tr>" for k, v in items
    )
    return (f'<details><summary>표로 보기</summary><table><thead><tr><th>보기</th><th>명</th><th>비율</th></tr></thead>'
            f"<tbody>{rows}</tbody></table></details>")


def bar_html(n, items, total):
    maxv = max((v for _, v in items), default=0) or 1
    top = max((v for _, v in items), default=0)
    rows = []
    for k, v in items:
        name, p = label_of(n, k), pct(v, total)
        rows.append(
            f'<div class="row"><div class="lab">{esc(name)}</div>'
            f'<div class="track"><div class="bar{" top" if v == top and v > 0 else ""}" style="width:{v * 100 / maxv:.1f}%" '
            f'tabindex="0" data-tip="{esc(name)}&#10;{v}명 · {p}%" aria-label="{esc(name)}: {v}명, {p}%"></div>'
            f'<span class="val">{p}%</span></div></div>'
        )
    return f'<div class="chart">{"".join(rows)}</div>'


def column_html(n, items, total):
    maxv = max((v for _, v in items), default=0) or 1
    top = max((v for _, v in items), default=0)
    cols = []
    for k, v in items:
        name, p = label_of(n, k), pct(v, total)
        short = name if Q[n][1] == "scale" else name.split(" ", 1)[1]
        cols.append(
            f'<div class="col"><div class="plot"><span class="val">{p}%</span>'
            f'<div class="cbar{" top" if v == top and v > 0 else ""}" style="height:{max(v * 130 / maxv, 2):.0f}px" tabindex="0" '
            f'data-tip="{esc(name)}&#10;{v}명 · {p}%" aria-label="{esc(name)}: {v}명, {p}%"></div></div>'
            f'<div class="clab">{esc(short)}</div></div>'
        )
    return f'<div class="columns">{"".join(cols)}</div>'


def donut_html(n, items, total):
    r, c = 54, 2 * 3.14159265 * 54
    gap = 2.5
    start = 0.0
    segs, legend = [], []
    s = sum(v for _, v in items) or 1
    for i, (k, v) in enumerate(items):
        name, p = label_of(n, k), pct(v, total)
        slot = min(i, SLOTS - 1) + 1
        length = c * v / s
        if v > 0:
            dash = max(length - gap, 0.5)
            segs.append(
                f'<circle class="seg s{slot}" r="{r}" cx="80" cy="80" fill="none" stroke-width="26" '
                f'stroke-dasharray="{dash:.2f} {c - dash:.2f}" stroke-dashoffset="{-start:.2f}" '
                f'tabindex="0" data-tip="{esc(name)}&#10;{v}명 · {p}%" aria-label="{esc(name)}: {v}명, {p}%"></circle>'
            )
        start += length
        legend.append(f'<li><span class="sw s{slot}"></span><span class="ln">{esc(name)}</span><b>{p}%</b></li>')
    return (
        f'<div class="donut"><svg viewBox="0 0 160 160" role="img" aria-label="{esc(Q[n][0])} 원형 그래프">'
        f'<g transform="rotate(-90 80 80)">{"".join(segs)}</g>'
        f'<text x="80" y="76" class="dc">{total}명</text><text x="80" y="96" class="dl">응답</text></svg>'
        f'<ul class="legend">{"".join(legend)}</ul></div>'
    )


def chart_card(n, data, total, analysis):
    title, kind, _ = Q[n]
    items = ordered_items(n, data["counts"])
    form = CHART[n]
    body = {"bar": bar_html, "column": column_html, "donut": donut_html}[form](n, items, total)
    unit = "응답자 중 고른 비율 (여러 개 선택)" if kind == "many" else "응답 비율"
    others = ""
    if data["others"]:
        li = "".join(f"<li>{esc(x)}</li>" for x in data["others"])
        others = f'<details><summary>기타 답변 {len(data["others"])}개</summary><ul class="others">{li}</ul></details>'
    text = "".join(f"<p>{x}</p>" for x in analysis)
    return (
        f'<section class="card" id="q{n}"><h3><span class="qn">{n}</span>{esc(title)}</h3>'
        f'<p class="sub">{unit} · 응답자 {total}명</p>{body}'
        f'<div class="analysis"><b>분석</b>{text}</div>'
        f"{table_html(n, items, total)}{others}</section>"
    )


# ── 문항별 분석 문장 ───────────────────────────────────────
def analyze(t, answers, total):
    def c(n, k):
        return t[n]["counts"].get(k, 0)

    def P(x):
        return f"<b>{pct(x, total)}%</b>"

    def top(n, k=1):
        items = [(a, b) for a, b in t[n]["counts"].items() if a != "기타"]
        return sorted(items, key=lambda kv: -kv[1])[:k]

    o = {n: Q[n][2] for n in Q}
    A = {}

    weekly = c(1, o[1][2]) + c(1, o[1][3])
    t1 = top(1)[0]
    A[1] = [f"주 1회 이상 운동하는 사람이 {P(weekly)}, 거의 안 하는 사람이 {P(c(1, o[1][0]))}예요.",
            f"가장 많은 답은 '{esc(t1[0])}'({pct(t1[1], total)}%)로, 평소 운동하는 여행자가 적지 않아요."]

    wanted = c(2, o[2][1])
    A[2] = [f"제주에서 운동을 '하고 싶었지만 못 했다'는 사람이 {P(wanted)}이고, 실제로 해 본 사람은 {P(c(2, o[2][0]))}예요.",
            "하고 싶었지만 못 한 사람들이 이 서비스가 가장 먼저 도울 수 있는 사용자예요." if wanted >= c(2, o[2][0])
            else "이미 해 본 사람이 더 많아, 처음 시도하는 사람보다 더 편하게 하려는 사람을 겨냥하는 편이 맞아요."]

    gear = sum(1 for a in answers if set(parse_many(a[3], o[3])[0]) & set(o[3][0:3]))
    t3 = top(3, 2)
    A[3] = [f"가장 많이 고른 이유는 '{esc(t3[0][0])}'({pct(t3[0][1], total)}%)와 '{esc(t3[1][0])}'({pct(t3[1][1], total)}%)예요.",
            f"준비물·샤워·짐 보관(①②③) 중 하나라도 고른 사람이 {P(gear)}로, 스테이션이 풀려는 문제와 맞닿아 있어요."]

    t4 = top(4, 2)
    A[4] = [f"딱 하나만 고르게 하면 '{esc(t4[0][0])}'가 {P(t4[0][1])}로 가장 커요.",
            f"여러 개 고를 때 1위('{esc(t3[0][0])}')와 비교하면, 자주 겪는 불편과 가장 큰 걸림돌이 "
            + ("같아요." if t4[0][0] == t3[0][0] else "달라요. 가장 큰 걸림돌을 먼저 풀어야 해요.")]

    mean5 = sum(int(k) * v for k, v in t[5]["counts"].items()) / (total or 1)
    hi, lo = c(5, "4") + c(5, "5"), c(5, "1") + c(5, "2")
    A[5] = [f"평균 <b>{mean5:.1f}점</b>이고, 4~5점이 {P(hi)}, 1~2점이 {P(lo)}예요.",
            "써 보고 싶은 사람이 그렇지 않은 사람보다 확실히 많아요." if hi >= 2 * lo
            else "관심은 있지만 확신은 약해서, 첫 이용 혜택처럼 처음 써 보게 하는 장치가 필요해요."]

    pay = total - c(6, o[6][4])
    over10k = c(6, o[6][1]) + c(6, o[6][2]) + c(6, o[6][3])
    t6 = top(6)[0]
    A[6] = [f"돈을 내고 쓰겠다는 사람이 {P(pay)}이고, 1만 원 이상 낼 수 있다는 사람은 {P(over10k)}예요.",
            f"가장 많은 답은 '{esc(t6[0])}'({pct(t6[1], total)}%)라, 1회 이용권 값은 이 구간에서 정하는 게 안전해요."]

    t7 = top(7, 2)
    wind = c(7, o[7][0])
    rank_wind = [k for k, _ in top(7, 6)].index(o[7][0]) + 1
    A[7] = [f"가장 끌리는 AI 기능은 '{esc(t7[0][0])}'({pct(t7[0][1], total)}%), 다음은 '{esc(t7[1][0])}'({pct(t7[1][1], total)}%)예요.",
            f"서비스의 차별점인 바람 코스(①)는 {P(wind)}로 {rank_wind}위예요."
            + (" 차별점이 실제로 끌리는 기능이라는 뜻이에요." if rank_wind <= 2 else " 차별점을 더 쉽게 설명하거나 다른 기능과 묶어야 해요.")]

    share = c(8, o[8][0]) + c(8, o[8][1])
    A[8] = [f"러닝 카드를 공유할 것 같다(①·②)는 사람이 {P(share)}, 관심 없다는 사람이 {P(c(8, o[8][3]))}예요.",
            f"'꼭 공유'는 {P(c(8, o[8][0]))}뿐이라, 카드를 공유하고 싶을 만큼 예쁘게 만드는 것이 확산의 열쇠예요."]

    run = c(9, o[9][0])
    t9 = top(9, 2)
    no_run = sum(1 for a in answers if o[9][0] not in parse_many(a[9], o[9])[0])
    A[9] = [f"해 보고 싶은 활동 1위는 '{esc(t9[0][0])}'({pct(t9[0][1], total)}%), 2위는 '{esc(t9[1][0])}'({pct(t9[1][1], total)}%)예요.",
            f"러닝을 고른 사람은 {P(run)}이고, 러닝 없이 다른 활동만 고른 사람도 {P(no_run)}라 걷기·바다 활동도 함께 다룰 만해요."]
    for n in PROFILE:
        if n in t:
            r = top(n, 2)
            line = f"가장 많은 답은 '{esc(r[0][0])}'({pct(r[0][1], total)}%)"
            if len(r) > 1 and r[1][1]:
                line += f", 다음은 '{esc(r[1][0])}'({pct(r[1][1], total)}%)"
            A[n] = [line + "예요.", PROFILE_NOTE[n]]
    return A


PROFILE_NOTE = {
    11: "동행에 따라 불편과 원하는 기능이 달라서, 아래 '대표 그룹'에서 나눠 봤어요.",
    12: "나이대는 코스 난이도와 거리를 정할 때 함께 봐야 해요.",
    13: "렌터카가 아닌 사람은 짐을 들고 다녀야 해서 짐 보관이 더 절실해요.",
    14: "해외에서 온 사람이 있다면 외국어 안내가 필요해요.",
}


def themes(free):
    groups_ = {name: [] for name, _ in THEMES}
    groups_["그 밖의 의견"] = []
    for text in free:
        low = text.lower()
        for name, words in THEMES:
            if any(w in low for w in words):
                groups_[name].append(text)
                break
        else:
            groups_["그 밖의 의견"].append(text)
    out = [(k, v) for k, v in groups_.items() if v]
    out.sort(key=lambda kv: (kv[0] == "그 밖의 의견", -len(kv[1])))
    return out


def themes_html(free):
    if not free:
        return '<section class="card"><p>자유 답변이 없어요.</p></section>'
    groups_ = themes(free)
    maxv = max(len(v) for _, v in groups_)
    cards = []
    for i, (name, texts) in enumerate(groups_, 1):
        counts = {}
        for x in texts:
            counts[x] = counts.get(x, 0) + 1
        li = ""
        for x, k in sorted(counts.items(), key=lambda kv: -kv[1]):
            times = f' <span class="times">×{k}</span>' if k > 1 else ""
            li += f"<li>{esc(x)}{times}</li>"
        p = pct(len(texts), len(free))
        cards.append(
            f'<div class="theme"><div class="th"><span class="rank">{i}</span><b>{esc(name)}</b>'
            f'<span class="tn">{len(texts)}개 · {p}%</span></div>'
            f'<div class="track"><div class="bar{" top" if i == 1 else ""}" style="width:{len(texts) * 100 / maxv:.1f}%" '
            f'tabindex="0" data-tip="{esc(name)}&#10;{len(texts)}개 · 자유 답변 중 {p}%"></div></div>'
            f'<ul class="free">{li}</ul></div>'
        )
    top_name, top_texts = groups_[0]
    note = (f'<div class="analysis"><b>분석</b><p>자유 답변 {len(free)}개를 비슷한 내용끼리 묶으면 '
            f"'{esc(top_name)}'가 {len(top_texts)}개({pct(len(top_texts), len(free))}%)로 가장 많아요.</p>"
            "<p>낱말로 자동으로 묶었기 때문에, 한 답변에 여러 주제가 섞여 있으면 먼저 맞은 주제 하나에만 들어가요.</p></div>")
    return f'<section class="card can-break">{"".join(cards)}{note}</section>'


# ── 인사이트 5가지 ─────────────────────────────────────────
def insights(t, answers, total, free):
    """(제목, 근거 숫자, 사이트 반영) 5개. 숫자에 따라 문장이 바뀐다."""
    def c(n, k):
        return t[n]["counts"].get(k, 0)

    def P(x, base=None):
        return f"<b>{pct(x, base or total)}%</b>"

    def rank(n):
        items = [(a, b) for a, b in t[n]["counts"].items() if a != "기타"]
        return sorted(items, key=lambda kv: -kv[1])

    o = {n: Q[n][2] for n in Q}
    out = []

    # 1. 문제와 가격: 짐·샤워·준비물
    gear = sum(1 for a in answers if set(parse_many(a[3], o[3])[0]) & set(o[3][0:3]))
    q4g = sum(c(4, k) for k in o[4][0:3])
    pay = total - c(6, o[6][4])
    over10k = c(6, o[6][1]) + c(6, o[6][2]) + c(6, o[6][3])
    price = rank(6)[0][0] if rank(6)[0][0] != o[6][4] else rank(6)[1][0]
    out.append((
        "여행 중 운동의 가장 큰 벽은 '짐·샤워·준비물'이고, 이걸 풀면 돈을 낼 의향도 있어요"
        if pct(gear, total) >= 60 else "짐·샤워·준비물은 여러 걸림돌 중 하나일 뿐이에요",
        f"①②③(준비물·샤워·짐) 중 하나라도 고른 사람 {P(gear)} · 가장 큰 걸림돌로 꼽은 사람 {P(q4g)} · "
        f"돈 내고 쓰겠다 {P(pay)} (1만 원 이상 {P(over10k)})",
        f"런 패스를 '짐 보관 + 샤워 + 음료' 묶음 하나로 팔고, 값은 가장 많이 고른 '{esc(price)}' 구간에 맞춰요.",
    ))

    # 2. 길과 안전
    where, alone = c(3, o[3][3]), c(3, o[3][5])
    fit = c(7, o[7][2])
    th = dict((k, len(v)) for k, v in themes(free)) if free else {}
    safe = th.get("함께 달리기·안전", 0)
    tops = themes(free)[0][0] if free else ""
    out.append((
        "'어디서, 누구와 달릴지' 모르는 막막함도 짐 문제만큼 커요"
        if where >= rank(3)[0][1] * 0.8 else "길 정보와 안전에 대한 걱정도 함께 풀어야 해요",
        f"'어디서 달릴지 모름' {P(where)} · '혼자 불안' {P(alone)} · AI 기능 중 '체력 맞춤' {P(fit)} · "
        f"자유 답변 '함께 달리기·안전' {safe}개" + (" (주제 1위)" if tops == "함께 달리기·안전" else ""),
        "코스 화면에 난이도와 '밤에도 밝은 길' 표시를 넣고, 같은 시간에 출발하는 사람과 함께 달리기 버튼을 둬요.",
    ))

    # 3. AI 기능 우선순위
    r7 = [k for k, _ in rank(7)]
    wind, wrank = c(7, o[7][0]), r7.index(o[7][0]) + 1
    top1 = rank(7)[0]
    if wrank == 1:
        title3 = "서비스의 차별점인 바람 코스가 가장 끌리는 AI 기능이에요"
        act3 = "일정 만들기 결과 맨 위에 '오늘의 바람 코스'를 보여 주고, 체력 맞춤은 그 아래 선택지로 둬요."
    elif wrank <= 2:
        title3 = "바람 코스는 통하지만, 혼자보다 '체력 맞춤'과 함께일 때 힘이 세요"
        act3 = f"일정 만들기 첫 질문으로 '{esc(top1[0])}'에 필요한 정보를 받고, 그 안에서 바람을 등지는 코스를 골라 줘요."
    else:
        title3 = "바람 코스만으로는 차별점이 약해요"
        act3 = f"홈의 첫 버튼을 '{esc(top1[0])}'로 바꾸고, 바람 코스는 그 결과에 덧붙이는 정보로 보여 줘요."
    out.append((
        title3,
        f"1위 '{esc(top1[0])}' {P(top1[1])} · 바람 코스 {P(wind)} ({wrank}위) · 날씨 따라 일정 바꾸기 {P(c(7, o[7][1]))}",
        act3,
    ))

    # 4. 공유
    share = c(8, o[8][0]) + c(8, o[8][1])
    must, none_ = c(8, o[8][0]), c(8, o[8][3])
    out.append((
        "러닝 카드는 '마음에 들면' 공유하겠다는 사람이 대부분이라, 카드가 예뻐야 퍼져요"
        if pct(must, total) < 25 else "러닝 카드를 꼭 공유하겠다는 사람이 많아 확산 가능성이 커요",
        f"공유할 것 같다(①·②) {P(share)} · '꼭 공유' {P(must)} · 저장만 {P(c(8, o[8][2]))} · 관심 없음 {P(none_)}",
        "러닝 카드에 그날의 바람 방향·일출 시각·풍경 사진을 넣고, 저장만 해도 '공유하기'가 한 번에 되게 해요.",
    ))

    # 5. 활동 넓히기
    run, hike, sea = c(9, o[9][0]), c(9, o[9][1]), c(9, o[9][3])
    no_run = sum(1 for a in answers if o[9][0] not in parse_many(a[9], o[9])[0])
    out.append((
        "러닝보다 걷기·오름을 하고 싶은 사람이 더 많아요" if hike > run
        else "러닝 다음으로 걷기·오름과 바다 활동 수요가 커요",
        f"걷기·하이킹 {P(hike)} · 러닝 {P(run)} · 해양 활동 {P(sea)} · 러닝 없이 다른 활동만 고른 사람 {P(no_run)}",
        "코스 화면에 '달리기 / 걷기·오름' 선택을 넣고, 서핑숍을 샤워·짐 보관 스테이션으로 함께 보여 줘요.",
    ))
    return out


def insights_html(items):
    li = "".join(
        f'<li class="ins"><div class="in">{i}</div><div><p class="it">{title}</p>'
        f'<p class="ie"><span class="k">근거</span><span>{ev}</span></p>'
        f'<p class="ia"><span class="k">사이트 반영</span><span>{act}</span></p></div></li>'
        for i, (title, ev, act) in enumerate(items, 1)
    )
    return f'<ol class="insights">{li}</ol>'


# ── 대표 그룹 (동행·사는 곳으로 묶기) ───────────────────────
SEGMENTS = [
    ("해외에서 온 여행자", "사는 곳이 '해외'", lambda a: a[14] == "해외"),
    ("아이·부모님과 온 가족", "동행이 '가족'", lambda a: a[11].startswith("가족")),
    ("혼자 온 여행자", "동행이 '혼자'", lambda a: a[11] == "혼자"),
    ("둘이·여럿이 온 커플·친구", "그 밖의 동행 (연인·배우자, 친구, 단체)", lambda a: True),
]


def segments(answers):
    out = []
    left = list(answers)
    for name, rule, fn in SEGMENTS:
        members = [a for a in left if fn(a)]
        left = [a for a in left if not fn(a)]
        if members:
            out.append((name, rule, members))
    return out


def mode(members, n, k=1):
    counts = {}
    for a in members:
        if Q[n][1] == "many":
            for o in parse_many(a[n], Q[n][2])[0]:
                counts[o] = counts.get(o, 0) + 1
        elif a[n]:
            counts[a[n]] = counts.get(a[n], 0) + 1
    return sorted(counts.items(), key=lambda kv: -kv[1])[:k]


def segments_html(answers, total):
    segs = segments(answers)
    if not segs:
        return ""
    bar, cards = [], []
    for i, (name, rule, m) in enumerate(segs):
        slot = min(i, SLOTS - 1) + 1
        n = len(m)
        p = pct(n, total)

        def f(n_q, k=1):
            return " · ".join(f"{esc(x)} {pct(v, n)}%" for x, v in mode(m, n_q, k))

        mean5 = sum(int(a[5].split(".")[0]) for a in m if a[5][:1].isdigit()) / n
        pain = mode(m, 4)[0]
        want = mode(m, 7)[0]
        free = [a[10] for a in m if a[10]]
        quote = ""
        if free:
            q = sorted(dict.fromkeys(free), key=lambda x: -free.count(x))[0]  # 같으면 먼저 나온 답
            quote = f'<p class="quote">“{esc(q)}”</p>'
        bar.append(f'<div class="sbar s{slot}" style="flex:{n}" tabindex="0" data-tip="{esc(name)}&#10;{n}명 · {p}%" '
                   f'aria-label="{esc(name)}: {n}명, {p}%"></div>')
        cards.append(
            f'<section class="card seg-card"><div class="sh"><span class="sw s{slot}"></span><h3>{esc(name)}</h3>'
            f'<span class="sp">{p}%<small>{n}명</small></span></div>'
            f'<p class="sub">묶은 기준: {esc(rule)}</p>'
            f'<dl>'
            f'<dt>동행</dt><dd>{f(11, 2)}</dd>'
            f'<dt>나이대</dt><dd>{f(12, 2)}</dd>'
            f'<dt>이동 수단</dt><dd>{f(13, 2)}</dd>'
            f'<dt>가장 큰 불편</dt><dd><b>{esc(pain[0])}</b> {pct(pain[1], n)}%</dd>'
            f'<dt>가장 원하는 기능</dt><dd><b>{esc(want[0])}</b> {pct(want[1], n)}%</dd>'
            f'<dt>이용 의향</dt><dd>평균 {mean5:.1f}점</dd>'
            f'</dl>{quote}</section>'
        )
    legend = "".join(
        f'<li><span class="sw s{min(i, SLOTS - 1) + 1}"></span>{esc(name)} <b>{pct(len(m), total)}%</b></li>'
        for i, (name, _, m) in enumerate(segs)
    )
    return (
        '<h2>대표 그룹 4개</h2>'
        '<p class="lead">응답자를 동행과 사는 곳으로 묶었어요. 해외 → 가족 → 혼자 → 그 밖의 순서로, 먼저 맞는 그룹 하나에만 들어가요. '
        '비율은 전체 응답자 기준, 그룹 안의 %는 그 그룹 인원 기준이에요.</p>'
        f'<div class="segbar">{"".join(bar)}</div><ul class="seglegend">{legend}</ul>'
        f'<div class="grid">{"".join(cards)}</div>'
    )


# ── 응답자 유형별 비교 그래프 ─────────────────────────────
SHORT = {"해외에서 온 여행자": "해외", "아이·부모님과 온 가족": "가족", "혼자 온 여행자": "혼자", "둘이·여럿이 온 커플·친구": "커플·친구"}


def _picked(a, n):
    if Q[n][1] == "many":
        return set(parse_many(a[n], Q[n][2])[0])
    return {a[n]}


def josa(word, with_final, without_final):
    """마지막 글자에 받침이 있으면 with_final, 없으면 without_final."""
    w = re.sub(r"\s*\([^)]*\)\s*$", "", word).rstrip(" '")  # 끝의 (…)는 빼고 본다
    last = w[-1] if w else ""
    if "가" <= last <= "힣":
        return with_final if (ord(last) - 0xAC00) % 28 else without_final
    return with_final


def compare_chart(title, sub, rows, segs, note_fn=None, show_tops=True):
    """rows: [(보기 이름, 응답이 이 보기에 해당하는지 fn)]. 그룹마다 비율을 묶음 막대로."""
    data = []
    for label, fn in rows:
        vals = [(sum(1 for a in m if fn(a)), len(m)) for _, _, m in segs]
        data.append((label, vals))
    allv = [sum(c for c, _ in v) for _, v in data]
    order = sorted(range(len(data)), key=lambda i: -allv[i])
    data = [data[i] for i in order]

    body = []
    for label, vals in data:
        bars = []
        for j, ((c, n), (gname, _, _)) in enumerate(zip(vals, segs)):
            p = pct(c, n)
            slot = min(j, SLOTS - 1) + 1
            bars.append(
                f'<div class="gtrack"><div class="gbar s{slot}" style="width:{p}%" tabindex="0" '
                f'data-tip="{esc(gname)} · {esc(label)}&#10;{n}명 중 {c}명 · {p}%" '
                f'aria-label="{esc(gname)}, {esc(label)}: {n}명 중 {c}명, {p}%"></div><span class="gval">{p}%</span></div>')
        body.append(f'<div class="grow"><div class="lab">{esc(label)}</div><div class="gbars">{"".join(bars)}</div></div>')

    # 분석: 그룹 사이 차이가 가장 큰 보기, 모든 그룹에서 높은 보기
    def gp(vals):
        return [pct(c, n) for c, n in vals]
    gap_label, gap_vals = max(data, key=lambda d: max(gp(d[1])) - min(gp(d[1])))
    ps = gp(gap_vals)
    hi, lo = ps.index(max(ps)), ps.index(min(ps))
    sh = [SHORT.get(g, g) for g, _, _ in segs]
    lines = [f"유형 사이 차이가 가장 큰 것은 '{esc(gap_label)}'{josa(gap_label, '이에요', '예요')}. "
             f"{sh[hi]} <b>{ps[hi]}%</b>, {sh[lo]} <b>{ps[lo]}%</b>로 {ps[hi] - ps[lo]}%p 차이 나요."]
    common_label, common_vals = max(data, key=lambda d: min(gp(d[1])))
    cmin = min(gp(common_vals))
    if cmin >= 30:
        lines.append(f"'{esc(common_label)}'{josa(common_label, '은', '는')} 모든 유형에서 {cmin}% 이상으로 고르게 높아요.")
    tops = [max(data, key=lambda d, j=j: gp(d[1])[j])[0] for j in range(len(segs))]
    if show_tops and len(set(tops)) > 1:
        lines.append("유형별 1위: " + " · ".join(f"{sh[j]} '{esc(tops[j])}'" for j in range(len(segs))) + ".")
    if note_fn:
        lines.append(note_fn(data))
    text = "".join(f"<p>{x}</p>" for x in lines[:3])

    head = "".join(f"<th>{esc(SHORT.get(g, g))} ({len(m)}명)</th>" for g, _, m in segs)
    trs = "".join(f"<tr><td>{esc(lb)}</td>" + "".join(f"<td>{c}명 · {pct(c, n)}%</td>" for c, n in v) + "</tr>" for lb, v in data)
    table = (f'<details><summary>표로 보기</summary><table><thead><tr><th>보기</th>{head}</tr></thead>'
             f'<tbody>{trs}</tbody></table></details>')
    return (f'<section class="card"><h3>{esc(title)}</h3><p class="sub">{esc(sub)}</p>'
            f'<div class="gchart">{"".join(body)}</div><div class="analysis"><b>분석</b>{text}</div>{table}</section>')


def compare_html(answers):
    segs = segments(answers)
    if len(segs) < 2:
        return ""
    o = {n: Q[n][2] for n in Q}
    legend = "".join(f'<li><span class="sw s{min(i, SLOTS - 1) + 1}"></span>{esc(name)} <b>{len(m)}명</b></li>'
                     for i, (name, _, m) in enumerate(segs))

    def opt_rows(n, labels=None):
        return [(labels[i] if labels else x, (lambda a, x=x: x in _picked(a, n))) for i, x in enumerate(o[n])]

    key = [
        ("이용 의향 4~5점", lambda a: a[5][:1] in ("4", "5")),
        ("1회에 1만 원 이상 낼 수 있다", lambda a: a[6] in o[6][1:4]),
        ("러닝 카드를 공유할 것 같다 (①·②)", lambda a: a[8] in o[8][0:2]),
        ("제주에서 운동하고 싶었지만 못 했다", lambda a: a[2] == o[2][1]),
    ]
    short7 = ["바람을 등지는 코스", "날씨 따라 바꾸기", "체력 맞춤 거리·난이도", "맛집·카페까지 잇는 일정", "짐을 도착지로 옮기기", "일출·일몰·계절 풍경 코스"]
    short3 = ["운동복·운동화 챙기기 번거로움", "운동 후 씻을 곳 없음", "짐 맡길 곳 없음", "어디서 달릴지 모름", "날씨·바람 걱정", "혼자 하기 불안", "일정이 빠듯함"]
    short9 = ["러닝", "걷기·하이킹", "자전거", "해양 활동", "회복과 휴식"]
    charts = [
        compare_chart("서비스 반응", "유형 안에서 해당하는 사람의 비율", key, segs, show_tops=False),
        compare_chart("운동을 망설이게 하는 이유 (3번, 여러 개)", "유형 안에서 고른 사람의 비율", opt_rows(3, short3), segs),
        compare_chart("가장 끌리는 AI 기능 (7번, 최대 2개)", "유형 안에서 고른 사람의 비율", opt_rows(7, short7), segs),
        compare_chart("해 보고 싶은 활동 (9번, 여러 개)", "유형 안에서 고른 사람의 비율", opt_rows(9, short9), segs),
    ]
    return (
        '<h2>응답자 유형별 비교</h2>'
        '<p class="lead">위 대표 그룹 4개를 같은 질문에서 나란히 놓았어요. 막대 길이는 그 유형 안에서의 비율(0~100%)이고, '
        '보기는 전체에서 많이 고른 순서예요. 유형마다 인원이 7~19명으로 적어서, 한두 명만 달라도 비율이 크게 움직여요.</p>'
        f'<ul class="seglegend">{legend}</ul>'
        f'<div class="grid">{"".join(charts)}</div>'
    )


# ── 그룹별 기능 우선순위 ────────────────────────────────
def theme_of(text):
    low = text.lower()
    for name, words in THEMES:
        if any(w in low for w in words):
            return name
    return ""


def _has(a, n, idx):
    """a의 n번 답에 Q[n] 보기 idx(0부터)가 들어 있는지."""
    opt = Q[n][2][idx]
    if Q[n][1] == "many":
        return opt in parse_many(a[n], Q[n][2])[0]
    return a[n] == opt


# (번호, 기능 이름, docs/기능목록.md의 분류, 필요 신호로 보는 답, 신호 설명)
FEATURES = [
    (1, "한 줄 대화로 여행 일정 만들기", "꼭 필요",
     lambda a: _has(a, 7, 3) or _has(a, 3, 6), "7번 ④ 맛집·카페까지 잇는 일정, 3번 ⑦ 일정이 빠듯함"),
    (2, "바람과 체력에 맞춘 편도 코스", "꼭 필요",
     lambda a: _has(a, 7, 0) or _has(a, 7, 2) or _has(a, 3, 3) or theme_of(a[10]) in ("코스 추천", "아이·가족"),
     "7번 ① 바람 코스·③ 체력 맞춤, 3번 ④ 어디서 달릴지 모름, 자유 답변 '코스 추천'·'아이·가족'"),
    (3, "스테이션 찾기와 런 패스 예약", "꼭 필요",
     lambda a: any(_has(a, 3, i) for i in (0, 1, 2)) or theme_of(a[10]) in ("샤워·씻을 곳", "짐 보관", "운동화·장비 대여"),
     "3번 ①②③ 준비물·샤워·짐, 자유 답변 '샤워'·'짐 보관'·'장비 대여'"),
    (4, "러닝 카드 만들기와 공유", "꼭 필요",
     lambda a: _has(a, 8, 0) or _has(a, 8, 1), "8번 ①·② 공유할 것 같다"),
    (5, "출발지에서 도착지로 짐 옮겨 주기", "있으면 좋음",
     lambda a: _has(a, 7, 4), "7번 ⑤ 짐 옮겨 주기"),
    (6, "당일 아침 날씨 확인과 코스 자동 조정", "있으면 좋음",
     lambda a: _has(a, 7, 1) or _has(a, 3, 4), "7번 ② 날씨 따라 바꾸기, 3번 ⑤ 날씨·바람 걱정"),
    (7, "러닝 외 활동 장비 대여", "있으면 좋음",
     lambda a: _has(a, 9, 2) or _has(a, 9, 3), "9번 ③ 자전거·④ 해양 활동"),
    (8, "일출·일몰·계절 풍경 코스", "있으면 좋음",
     lambda a: _has(a, 7, 5) or theme_of(a[10]) == "풍경·기록·날씨", "7번 ⑥ 풍경 코스, 자유 답변 '풍경·기록'"),
    (9, "달리는 중 음성 안내와 비상 연락", "나중에",
     lambda a: _has(a, 3, 5), "3번 ⑥ 혼자 하기 불안"),
    (10, "함께 달리기 매칭과 러닝 여권", "나중에",
     lambda a: theme_of(a[10]) == "함께 달리기·안전" or (_has(a, 3, 5) and a.get(11) == "혼자"),
     "자유 답변 '함께 달리기·안전', 혼자 온 사람의 3번 ⑥"),
]
TIER_CLASS = {"꼭 필요": "t1", "있으면 좋음": "t2", "나중에": "t3"}


def feature_scores(members):
    n = len(members) or 1
    scores = [(no, name, tier, sum(1 for a in members if fn(a)) * 100 / n) for no, name, tier, fn, _ in FEATURES]
    return sorted(scores, key=lambda x: (-x[3], x[0]))


def rank_of(sc, no):
    """점수가 같으면 같은 순위 (1, 1, 3 …)."""
    v = [x[3] for x in sc if x[0] == no][0]
    return 1 + sum(1 for x in sc if round(x[3]) > round(v))


def priorities_html(answers, total):
    segs = segments(answers)
    if not segs:
        return ""
    ranked = [(name, m, feature_scores(m)) for name, _, m in segs]

    # 1) 기능 × 그룹 표
    head = "".join(f'<th><span class="sw s{min(i, SLOTS - 1) + 1}"></span>{esc(name)}</th>' for i, (name, _, _) in enumerate(ranked))
    rows = []
    for no, fname, tier, _, _ in FEATURES:
        cells = []
        for _, _, sc in ranked:
            r = rank_of(sc, no)
            v = [x[3] for x in sc if x[0] == no][0]
            cls = ' class="hot"' if r <= 3 else ""
            cells.append(f'<td{cls}><b>{r}위</b> <span>{v:.0f}%</span></td>')
        rows.append(f'<tr><td class="fn"><span class="fno">{no}</span>{esc(fname)} '
                    f'<span class="tier {TIER_CLASS[tier]}">{tier}</span></td>{"".join(cells)}</tr>')
    table = (f'<div class="tablewrap"><table class="prio"><thead><tr><th>기능 (docs/기능목록.md)</th>{head}</tr></thead>'
             f'<tbody>{"".join(rows)}</tbody></table></div>')

    # 2) 그룹별 카드: 1~3순위 + 분류와 다른 점
    cards = []
    for i, (gname, m, sc) in enumerate(ranked):
        slot = min(i, SLOTS - 1) + 1
        top3 = [f for f in sc if rank_of(sc, f[0]) <= 3]  # 같은 순위면 함께 보여 준다
        li = "".join(
            f'<li><div class="pl"><span class="pr">{rank_of(sc, no)}</span><span class="pn">{esc(fname)}</span>'
            f'<span class="tier {TIER_CLASS[tier]}">{tier}</span><span class="pv">{v:.0f}%</span></div>'
            f'<div class="track"><div class="bar{" top" if rank_of(sc, no) == 1 else ""}" style="width:{v:.1f}%" tabindex="0" '
            f'data-tip="{esc(fname)}&#10;{esc(gname)} 중 {v:.0f}%가 필요 신호"></div></div></li>'
            for no, fname, tier, v in top3
        )
        notes = []
        up = [f for f in top3 if f[2] != "꼭 필요"]
        if up:
            notes.append("앞당길 후보: " + ", ".join(f"{f[0]}. {esc(f[1])} ({f[2]})" for f in up))
        low = [f for f in sc if f[2] == "꼭 필요" and rank_of(sc, f[0]) > 5]
        if low:
            notes.append("이 그룹에는 덜 급함: " + ", ".join(f"{f[0]}. {esc(f[1])}" for f in low))
        if not notes:
            notes.append("1~3위가 모두 '꼭 필요' 기능이라 지금 계획과 잘 맞아요.")
        note_html = "".join(f"<p>{x}</p>" for x in notes)
        cards.append(
            f'<section class="card seg-card"><div class="sh"><span class="sw s{slot}"></span><h3>{esc(gname)}</h3>'
            f'<span class="sp">{len(m)}명</span></div>'
            f'<ol class="plist">{li}</ol><div class="analysis"><b>기능 목록과 비교</b>{note_html}</div></section>'
        )

    rules = "".join(f"<li><b>{no}. {esc(name)}</b>: {esc(desc)}</li>" for no, name, _, _, desc in FEATURES)
    return (
        '<h2>그룹별 기능 우선순위</h2>'
        '<p class="lead">각 기능이 필요하다는 신호(아래 "점수 매긴 방법"의 답)를 보인 사람이 그룹 안에서 몇 %인지로 순위를 매겼어요. '
        '표에서 칸이 칠해진 것이 그 그룹의 1~3순위예요.</p>'
        f'{table}'
        f'<details class="rules"><summary>점수 매긴 방법</summary><ul>{rules}</ul></details>'
        f'<div class="grid" style="margin-top:16px">{"".join(cards)}</div>'
    )


def build(answers):
    total = len(answers)
    t = tally(answers)
    g = groups(answers)
    A = analyze(t, answers, total)

    c5 = t[5]["counts"]
    mean5 = sum(int(k) * v for k, v in c5.items()) / (total or 1)
    like = c5["4"] + c5["5"]
    c6 = t[6]["counts"]
    pay = total - c6["돈을 내고 쓰지는 않겠다"]
    c8 = t[8]["counts"]
    share = c8["꼭 공유할 것 같다"] + c8["마음에 들면 공유할 것 같다"]

    gnames = {"A": "짐 때문에 포기한 러너", "B": "혼자가 불안한 입문자", "C": "기록하고 나누는 여행자", "D": "러닝보다 오름과 바다"}
    grows = "".join(f"<tr><td>{k}. {gnames[k]}</td><td>{v}명</td><td>{pct(v, total)}%</td></tr>" for k, v in g.items())

    free = [a[10] for a in answers if a[10]]

    tiles = [
        (f"{total}명", "응답자"),
        (f"{mean5:.1f}점", "이용 의향 평균 (5점 만점)"),
        (f"{pct(like, total)}%", "이용 의향 4~5점"),
        (f"{pct(pay, total)}%", "돈을 내고 쓰겠다"),
        (f"{pct(share, total)}%", "러닝 카드 공유 의향"),
    ]
    tiles_html = "".join(f'<div class="tile"><div class="big">{a}</div><div class="cap">{b}</div></div>' for a, b in tiles)
    charts = "".join(chart_card(n, t[n], total, A[n]) for n in questions())
    seg = (segments_html(answers, total) + compare_html(answers) + priorities_html(answers, total)
           if set(PROFILE) <= PRESENT else "")
    ins = insights_html(insights(t, answers, total, free))

    banner = (
        '<div class="warn" role="note"><b>가상 응답이에요.</b> 아래 숫자는 실제 사람이 아니라 '
        '실습을 위해 자동으로 만들어 구글폼에 제출한 응답에서 나왔어요. '
        '기획 판단의 근거로 쓰지 말고, 실제 설문을 받은 뒤 이 리포트를 다시 만들어야 해요.</div>'
        if SIMULATED else ""
    )
    return TEMPLATE.format(
        title_tag="[실습·가상 응답] " if SIMULATED else "",
        banner=banner, total=total, tiles=tiles_html, grows=grows, charts=charts,
        themes=themes_html(free), nfree=len(free), source=esc(XLSX.name), insights=ins, segments=seg, nq=len(questions()) + 1,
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
  --s1: #257de0; --s2: #f47230; --s3: #00b894; --s4: #f2a600; --s5: #ee7fac;
  --brand: #1d3557; --accent: #c2552d; --note-bg: #f3f6fa; --hot: #e6f0fc;
  --warn-bg: #fff4e5; --warn-line: #f2a600;
}}
@media screen and (prefers-color-scheme: dark) {{
  :root:where(:not([data-theme="light"])) .viz-root {{
    color-scheme: dark;
    --bg: #111214; --surface-1: #191919; --line: #2c2f33;
    --text-primary: #efefef; --text-secondary: #9c9c9c;
    --series-1: #338ced; --series-1-top: #6aaaf2; --track: #24272b;
    --s1: #338ced; --s2: #e76624; --s3: #00a888; --s4: #d28e05; --s5: #e24d8b;
    --brand: #9fb8d9; --accent: #e76624; --note-bg: #20242a; --hot: #1b2b40;
    --warn-bg: #2d2412; --warn-line: #d28e05;
  }}
}}
* {{ box-sizing: border-box; }}
body {{ margin: 0; }}
.viz-root {{ background: var(--bg); color: var(--text-primary); min-height: 100vh;
  font-family: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif; line-height: 1.6; }}
.wrap {{ max-width: 960px; margin: 0 auto; padding: 32px 20px 64px; }}
header h1 {{ margin: 0 0 4px; font-size: 26px; color: var(--brand); }}
header p {{ margin: 0; color: var(--text-secondary); }}
.warn {{ margin: 20px 0; padding: 14px 16px; background: var(--warn-bg); border-left: 4px solid var(--warn-line); border-radius: 8px; }}
h2 {{ font-size: 19px; margin: 36px 0 12px; }}
.tiles {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }}
.tile {{ background: var(--surface-1); border: 1px solid var(--line); border-radius: 12px; padding: 16px; }}
.big {{ font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; }}
.cap {{ color: var(--text-secondary); font-size: 14px; }}
.grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 16px; }}
@media (max-width: 520px) {{ .grid {{ grid-template-columns: 1fr; }} }}
.card {{ background: var(--surface-1); border: 1px solid var(--line); border-radius: 12px; padding: 18px; }}
.card h3 {{ margin: 0; font-size: 16px; display: flex; gap: 8px; align-items: baseline; }}
.qn {{ color: var(--text-secondary); font-variant-numeric: tabular-nums; }}
.sub {{ margin: 2px 0 14px; color: var(--text-secondary); font-size: 13px; }}
/* 가로 막대 */
.row {{ margin-bottom: 10px; }}
.gchart {{ margin-top: 10px; }}
.grow {{ margin-bottom: 12px; }}
.grow .lab {{ font-size: 13px; margin-bottom: 3px; }}
.gbars {{ display: grid; gap: 2px; }}
.gtrack {{ display: flex; align-items: center; gap: 6px; height: 8px; }}
.gbar {{ height: 8px; min-width: 2px; border-radius: 0 4px 4px 0; }}
.gval {{ font-size: 11px; line-height: 1; color: var(--text-secondary); font-variant-numeric: tabular-nums; }}
.lab {{ font-size: 13px; margin-bottom: 3px; }}
.track {{ display: flex; align-items: center; gap: 8px; }}
.bar {{ height: 16px; min-width: 2px; background: var(--series-1); border-radius: 0 4px 4px 0; }}
.bar.top, .cbar.top {{ background: var(--series-1-top); }}
.val {{ font-size: 13px; color: var(--text-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }}
/* 세로 막대 */
.columns {{ display: flex; gap: 10px; }}
.col {{ flex: 1; display: flex; flex-direction: column; align-items: stretch; }}
.plot {{ height: 156px; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; border-bottom: 1px solid var(--line); }}
.cbar {{ width: 24px; background: var(--series-1); border-radius: 4px 4px 0 0; }}
.plot .val {{ margin-bottom: 4px; }}
.clab {{ font-size: 12px; color: var(--text-secondary); text-align: center; margin-top: 6px; line-height: 1.35; word-break: keep-all; }}
/* 원형 */
.donut {{ display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }}
.donut svg {{ width: 160px; height: 160px; flex: none; }}
.seg {{ cursor: default; }}
.s1 {{ stroke: var(--s1); background: var(--s1); }} .s2 {{ stroke: var(--s2); background: var(--s2); }}
.s3 {{ stroke: var(--s3); background: var(--s3); }} .s4 {{ stroke: var(--s4); background: var(--s4); }}
.s5 {{ stroke: var(--s5); background: var(--s5); }}
.dc {{ font-size: 20px; font-weight: 700; text-anchor: middle; fill: var(--text-primary); }}
.dl {{ font-size: 12px; text-anchor: middle; fill: var(--text-secondary); }}
.legend {{ list-style: none; margin: 0; padding: 0; flex: 1; min-width: 180px; font-size: 13px; }}
.legend li {{ display: flex; align-items: center; gap: 8px; padding: 3px 0; }}
.legend .ln {{ flex: 1; }}
.legend b {{ font-variant-numeric: tabular-nums; }}
.sw {{ width: 12px; height: 12px; border-radius: 3px; flex: none; }}
[data-tip]:focus {{ outline: 2px solid var(--text-primary); outline-offset: 2px; }}
.bar:hover, .cbar:hover {{ outline: 2px solid var(--text-primary); outline-offset: 2px; }}
.seg:hover {{ stroke-width: 30; }}
/* 분석 */
.segbar {{ display: flex; gap: 2px; height: 18px; margin-bottom: 8px; }}
.sbar {{ min-width: 4px; }}
.sbar:first-child {{ border-radius: 4px 0 0 4px; }} .sbar:last-child {{ border-radius: 0 4px 4px 0; }}
.seglegend {{ list-style: none; display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0 0 14px; padding: 0; font-size: 13px; }}
.seglegend li {{ display: flex; align-items: center; gap: 6px; }}
.seg-card .sh {{ display: flex; align-items: center; gap: 8px; }}
.seg-card .sh h3 {{ flex: 1; }}
.sp {{ font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }}
.sp small {{ font-size: 12px; font-weight: 400; color: var(--text-secondary); margin-left: 4px; }}
.seg-card dl {{ display: grid; grid-template-columns: 116px 1fr; gap: 6px 10px; margin: 0; font-size: 14px; }}
.seg-card dt {{ color: var(--text-secondary); }}
.seg-card dd {{ margin: 0; }}
.quote {{ margin: 12px 0 0; padding: 8px 12px; background: var(--note-bg); border-radius: 8px; font-size: 14px; color: var(--text-secondary); }}
.tablewrap {{ overflow-x: auto; background: var(--surface-1); border: 1px solid var(--line); border-radius: 12px; }}
table.prio {{ margin: 0; font-size: 13px; min-width: 720px; }}
table.prio th, table.prio td {{ padding: 8px 10px; vertical-align: middle; }}
table.prio th {{ font-weight: 600; text-align: center !important; white-space: nowrap; }}
table.prio th:first-child {{ text-align: left !important; }}
table.prio th .sw {{ display: inline-block; vertical-align: -1px; margin-right: 5px; }}
table.prio td {{ text-align: center !important; white-space: nowrap; }}
table.prio td span {{ color: var(--text-secondary); }}
table.prio td.fn {{ text-align: left !important; white-space: normal; }}
table.prio td.hot {{ background: var(--hot); }}
.fno {{ display: inline-block; min-width: 20px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }}
.tier {{ display: inline-block; font-size: 11px; border-radius: 999px; padding: 0 7px; margin-left: 4px; border: 1px solid; white-space: nowrap; }}
.tier.t1 {{ color: var(--accent); }} .tier.t2 {{ color: var(--series-1); }} .tier.t3 {{ color: var(--text-secondary); }}
.rules {{ margin-top: 10px; }} .rules ul {{ margin: 6px 0 0; padding-left: 20px; }} .rules li {{ margin-bottom: 3px; }}
.plist {{ list-style: none; margin: 12px 0 0; padding: 0; }}
.plist li {{ margin-bottom: 12px; }}
.pl {{ display: flex; align-items: baseline; gap: 6px; font-size: 14px; margin-bottom: 4px; }}
.pr {{ font-weight: 700; color: var(--text-secondary); min-width: 14px; }}
.pn {{ font-weight: 600; }}
.pv {{ margin-left: auto; font-variant-numeric: tabular-nums; color: var(--text-secondary); }}
.lead {{ margin: -4px 0 12px; color: var(--text-secondary); font-size: 14px; }}
.insights {{ list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }}
.ins {{ display: flex; gap: 14px; background: var(--surface-1); border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px; }}
.in {{ flex: none; width: 28px; height: 28px; border-radius: 50%; background: var(--brand); color: var(--surface-1);
  display: grid; place-items: center; font-weight: 700; font-size: 14px; }}
.ins p {{ margin: 0; }}
.it {{ font-weight: 700; font-size: 16px; margin-bottom: 6px !important; }}
.ie, .ia {{ font-size: 14px; display: flex; gap: 8px; align-items: baseline; margin-top: 3px !important; }}
.ie {{ color: var(--text-secondary); }}
.k {{ flex: none; font-size: 11px; font-weight: 700; border-radius: 999px; padding: 0 7px; border: 1px solid currentColor; }}
.ie .k {{ color: var(--text-secondary); }}
.ia .k {{ color: var(--accent); }}
.analysis {{ margin-top: 14px; padding: 10px 12px; background: var(--note-bg); border-radius: 8px; font-size: 14px; }}
.analysis > b {{ display: block; font-size: 12px; color: var(--accent); margin-bottom: 2px; }}
.analysis p {{ margin: 2px 0; }}
details {{ margin-top: 8px; font-size: 13px; }}
summary {{ cursor: pointer; color: var(--text-secondary); }}
table {{ border-collapse: collapse; width: 100%; margin-top: 6px; }}
th, td {{ text-align: left; padding: 4px 6px; border-bottom: 1px solid var(--line); }}
td:nth-child(n+2), th:nth-child(n+2) {{ text-align: right; font-variant-numeric: tabular-nums; }}
.others {{ margin: 6px 0 0; padding-left: 20px; }}
/* 주관식 주제 */
.theme {{ padding: 12px 0; border-bottom: 1px solid var(--line); }}
.theme:first-child {{ padding-top: 0; }}
.th {{ display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; }}
.rank {{ font-size: 12px; font-weight: 700; color: var(--text-secondary); min-width: 14px; }}
.tn {{ margin-left: auto; font-size: 13px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }}
.free {{ margin: 8px 0 0; padding-left: 20px; font-size: 14px; }}
.free li {{ margin-bottom: 3px; }}
.times {{ color: var(--text-secondary); font-size: 12px; }}
#tip {{ position: fixed; pointer-events: none; background: var(--text-primary); color: var(--surface-1);
  font-size: 13px; padding: 6px 10px; border-radius: 6px; white-space: pre-line; opacity: 0; transition: opacity .1s; max-width: 280px; z-index: 10; }}
footer {{ margin-top: 40px; color: var(--text-secondary); font-size: 13px; }}
a {{ color: var(--series-1); }}
header {{ display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px 16px; }}
header > div:first-child {{ flex: 1 1 420px; }}
.print-btn {{ flex: none; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
  color: #fff; background: var(--series-1); border: 0; border-radius: 8px; padding: 9px 16px; }}
.print-btn:hover {{ background: var(--series-1-top); }}
.actions {{ display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; flex: none; }}
a.print-btn {{ text-decoration: none; display: inline-block; }}
.print-btn.ghost {{ background: var(--surface-1); color: var(--series-1-top); border: 1px solid var(--line); }}
.print-btn.ghost:hover {{ background: var(--track); }}
@media (max-width: 560px) {{ header {{ flex-direction: column; }} .actions {{ justify-content: flex-start; }} }}
.print-btn:focus-visible {{ outline: 2px solid var(--series-1-top); outline-offset: 2px; }}

/* 인쇄·PDF: A4, 버튼 숨김, 그래프와 카드가 페이지 중간에서 잘리지 않게 */
@page {{ size: A4 portrait; margin: 14mm 12mm; }}
@media print {{
  .viz-root {{ background: #fff; min-height: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
  .wrap {{ max-width: none; padding: 0; zoom: .78; }}
  .card, .tile {{ padding: 12px 14px; }}
  .no-print, #tip {{ display: none !important; }}
  .grid {{ grid-template-columns: 1fr; gap: 10px; }}
  h2 {{ break-after: avoid; page-break-after: avoid; margin-top: 24px; }}
  .lead {{ break-after: avoid; page-break-after: avoid; }}
  .card, .tile, .ins, .seg-card, .theme, .segbar, .seglegend, .warn, .tablewrap, table, tr,
  .plist li, svg, details {{ break-inside: avoid; page-break-inside: avoid; }}
  .card.can-break {{ break-inside: auto; page-break-inside: auto; }}  /* 긴 목록은 주제 묶음 사이에서만 나뉨 */
  .tablewrap {{ overflow: visible; }}
  table.prio {{ min-width: 0; font-size: 11px; }}
  table.prio th, table.prio td {{ padding: 5px 6px; }}
  a {{ color: inherit; text-decoration: none; }}
  footer {{ margin-top: 10px; break-before: avoid; page-break-before: avoid; }}
}}
</style>
</head>
<body>
<div class="viz-root">
<div class="wrap">
<header>
  <div>
    <h1>런스테이션 제주 설문 리포트</h1>
    <p>제주 여행 중 운동에 대한 사용자 설문 {nq}문항 · 응답자 {total}명</p>
  </div>
  <div class="actions no-print">
    <button type="button" class="print-btn" onclick="window.print()">PDF로 저장</button>
    <a class="print-btn ghost" href="report.docx" download>Word로 받기</a>
    <a class="print-btn ghost" href="report.xlsx" download>Excel로 받기</a>
  </div>
</header>
{banner}

<h2>한눈에 보기</h2>
<div class="tiles">{tiles}</div>

<h2>인사이트 5가지</h2>
<p class="lead">아래 숫자를 바탕으로 뽑은 핵심 발견이에요. 숫자가 바뀌면 문장도 함께 바뀌어요.</p>
{insights}

{segments}

<h2>문항별 결과</h2>
<div class="grid">{charts}</div>

<h2>10. "이런 게 있으면 좋겠다" 자유 답변 ({nfree}개, 비슷한 내용끼리 묶음)</h2>
{themes}

<h2>페르소나 그룹에 해당하는 응답자</h2>
<section class="card">
<p class="sub" style="margin-top:0">docs/페르소나.md의 그룹 규칙으로 나눴어요. 한 사람이 여러 그룹에 들어갈 수도, 어느 그룹에도 안 들어갈 수도 있어요.</p>
<table><thead><tr><th>그룹</th><th>명</th><th>비율</th></tr></thead><tbody>{grows}</tbody></table>
</section>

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
    print(f"{XLSX.name}의 응답 {len(data)}개로 {OUT.name}을 만들었어요.")
