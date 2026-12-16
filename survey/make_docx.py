"""설문 응답 엑셀로 Word 보고서(report.docx)를 만든다.

    python survey/make_docx.py [응답 엑셀 경로]

담는 것: 한눈에 보기, 인사이트 5가지, 대표 그룹(+ 그룹별 기능 우선순위), 문항별 결과와 분석, 페르소나.
그래프 대신 결과 숫자를 표로 넣는다. 숫자와 문장은 report.html과 같은 함수(survey/make_report.py)에서 나온다.
"""
import html
import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

sys.path.insert(0, str(Path(__file__).parent))
import make_report as mr  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "report.docx"
PERSONA_MD = ROOT / "docs" / "페르소나.md"

FONT_KO = "맑은 고딕"
FONT_EN = "Arial"
INK = RGBColor(0x19, 0x19, 0x19)
MUTED = RGBColor(0x66, 0x66, 0x66)
BRAND = RGBColor(0x1D, 0x35, 0x57)
HEAD_FILL = "EEF1F5"
HOT_FILL = "E6F0FC"
WARN_FILL = "FFF4E5"


# ── 글자·문단 도우미 ─────────────────────────────────────
def plain(s):
    """리포트 문장의 HTML 태그를 걷어 낸다."""
    return html.unescape(re.sub(r"<[^>]+>", "", s))


def set_font(run, size=None, bold=None, color=None):
    run.font.name = FONT_EN
    rpr = run._element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.insert(0, fonts)
    for k in ("w:ascii", "w:hAnsi", "w:cs"):
        fonts.set(qn(k), FONT_EN)
    fonts.set(qn("w:eastAsia"), FONT_KO)
    if size:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = color
    return run


def para(doc_or_cell, text="", size=10.5, bold=False, color=INK, after=4, align=None, style=None):
    p = doc_or_cell.add_paragraph(style=style) if style else doc_or_cell.add_paragraph()
    if text:
        add_rich(p, text, size=size, bold=bold, color=color)
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.space_before = Pt(0)
    if align:
        p.alignment = align
    return p


def add_rich(p, text, size=10.5, bold=False, color=INK):
    """**굵게** 표시를 살려서 넣는다."""
    for i, part in enumerate(re.split(r"\*\*", text)):
        if part:
            set_font(p.add_run(part), size=size, bold=bold or i % 2 == 1, color=color)


def heading(doc, text, level):
    h = doc.add_heading(level=level)
    set_font(h.add_run(text), size={1: 16, 2: 13, 3: 11.5}[level], bold=True, color=BRAND if level < 3 else INK)
    pf = h.paragraph_format
    pf.space_before = Pt({1: 18, 2: 12, 3: 8}[level])
    pf.space_after = Pt({1: 8, 2: 6, 3: 4}[level])
    pf.keep_with_next = True
    return h


def shade(cell, fill):
    tcpr = cell._element.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tcpr.append(shd)


def no_split(row):
    trpr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:cantSplit")
    trpr.append(el)


def repeat_header(row):
    trpr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    trpr.append(el)


def table(doc, header, rows, widths, align=None, hot=None, size=9.5, keep_all=False):
    """header: 머리글 목록, rows: 행 목록(문자열), widths: cm, align: 열별 'l'/'r'/'c', hot: 칠할 (행, 열) 집합."""
    t = doc.add_table(rows=1, cols=len(header))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    align = align or ["l"] * len(header)
    amap = {"l": WD_ALIGN_PARAGRAPH.LEFT, "r": WD_ALIGN_PARAGRAPH.RIGHT, "c": WD_ALIGN_PARAGRAPH.CENTER}

    def fill(cell, text, w, a, bold=False):
        cell.width = Cm(w)
        p = cell.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        p.alignment = amap[a]
        add_rich(p, str(text), size=size, bold=bold)

    for j, h in enumerate(header):
        c = t.rows[0].cells[j]
        fill(c, h, widths[j], "c" if align[j] != "l" else "l", bold=True)
        shade(c, HEAD_FILL)
    repeat_header(t.rows[0])
    no_split(t.rows[0])
    for i, r in enumerate(rows):
        cells = t.add_row().cells
        for j, v in enumerate(r):
            fill(cells[j], v, widths[j], align[j])
            if hot and (i, j) in hot:
                shade(cells[j], HOT_FILL)
        no_split(t.rows[-1])
    # 짧은 표는 한 쪽에 통째로 (마지막 행 빼고 모두 '다음 문단과 함께')
    if len(t.rows) <= 22:
        for row in (t.rows if keep_all else t.rows[:-1]):
            for c in row.cells:
                for p_ in c.paragraphs:
                    p_.paragraph_format.keep_with_next = True
    # 열 너비 (Word가 tblGrid를 따르도록)
    for j, w in enumerate(widths):
        t.columns[j].width = Cm(w)
    gap = doc.add_paragraph()
    gap.paragraph_format.space_after = Pt(2)
    gap.paragraph_format.keep_with_next = keep_all
    return t


def kv_table(doc, pairs, key_w=3.6, val_w=13.4):
    return table(doc, ["항목", "내용"], pairs, [key_w, val_w])


def note_box(doc, text, fill=WARN_FILL):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    c = t.rows[0].cells[0]
    c.width = Cm(17)
    shade(c, fill)
    p = c.paragraphs[0]
    add_rich(p, text, size=10, color=RGBColor(0x7A, 0x45, 0x00))
    p.paragraph_format.space_after = Pt(0)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def pct(x, base):
    return f"{mr.pct(x, base)}%"


# ── 페르소나 문서 읽기 ─────────────────────────────────────
def read_personas():
    """docs/페르소나.md에서 4명의 표를 읽는다. [(코드, 제목, [(항목, 내용)…])]"""
    text = PERSONA_MD.read_text(encoding="utf-8")
    out = []
    for m in re.finditer(r"^## ([A-D])\. (.+?)\n(.*?)(?=^## |\Z)", text, flags=re.S | re.M):
        code, title, body = m.group(1), m.group(2).strip(), m.group(3)
        rows = []
        for line in body.splitlines():
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(cells) == 2 and cells[0] not in ("항목", "---") and not set(cells[0]) <= set("-"):
                rows.append((cells[0], cells[1]))
        out.append((code, title, rows))
    return out


def persona_rules():
    text = PERSONA_MD.read_text(encoding="utf-8")
    rules = {}
    for line in text.splitlines():
        m = re.match(r"\|\s*([A-D])\. ([^|]+)\|([^|]+)\|([^|]+)\|", line)
        if m:
            rules[m.group(1)] = (m.group(2).strip(), m.group(3).strip(), m.group(4).strip())
    return rules


# ── 숫자 모으기 ─────────────────────────────────────────
def mean5(members):
    v = [int(a[5].split(".")[0]) for a in members if a[5][:1].isdigit()]
    return sum(v) / len(v) if v else 0


def evidence(code, members, answers, total):
    """페르소나의 '근거' 칸 문장."""
    o3, o7, o8, o9 = (mr.Q[n][2] for n in (3, 7, 8, 9))
    n = len(members)

    def share(fn):
        return pct(sum(1 for a in answers if fn(a)), total)

    def picked(a, q):
        return set(mr.parse_many(a[q], mr.Q[q][2])[0])

    head = f"그룹 {code} · 응답자 중 {n}명({pct(n, total)})"
    tail = f" · 이 그룹의 이용 의향 평균 {mean5(members):.1f}점" if n else ""
    if code == "A":
        body = f" · 전체 중 3번에서 ①②③을 하나라도 고른 비율 {share(lambda a: picked(a, 3) & set(o3[0:3]))}"
    elif code == "B":
        body = (f" · 전체 중 3번에서 ④⑤⑥을 하나라도 고른 비율 {share(lambda a: picked(a, 3) & set(o3[3:6]))}"
                f" · 7번 ①(바람 코스)·③(체력 맞춤) 중 하나를 고른 비율 {share(lambda a: picked(a, 7) & {o7[0], o7[2]})}")
    elif code == "C":
        body = (f" · 전체 중 8번 ①·② 선택 비율 {share(lambda a: a[8] in o8[0:2])}"
                f" · 7번 ⑥ 선택 비율 {share(lambda a: o7[5] in picked(a, 7))}")
    else:
        body = f" · 전체 중 9번에서 러닝 없이 다른 활동만 고른 비율 {share(lambda a: o9[0] not in picked(a, 9))}"
    return head + body + tail + " · **가상 응답 기준**"


# ── 문서 만들기 ─────────────────────────────────────────
def build():
    answers = mr.load()
    total = len(answers)
    t = mr.tally(answers)
    A = mr.analyze(t, answers, total)
    free = [a[10] for a in answers if a.get(10)]

    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = Cm(2)
    sec.top_margin = sec.bottom_margin = Cm(2)
    st = doc.styles["Normal"]
    st.font.name = FONT_EN
    st.font.size = Pt(10.5)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), FONT_KO)

    # 쪽 번호
    fp = sec.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(fp.add_run("런스테이션 제주 설문 리포트 · "), size=8.5, color=MUTED)
    r = fp.add_run()
    for tag, txt in (("begin", None), (None, "PAGE"), ("end", None)):
        if tag:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), tag)
        else:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = txt
        r._element.append(el)
    set_font(r, size=8.5, color=MUTED)

    # 표지 머리
    p = para(doc, "런스테이션 제주 설문 리포트", size=20, bold=True, color=BRAND, after=2)
    para(doc, f"제주 여행 중 운동에 대한 사용자 설문 {len(mr.questions()) + 1}문항 · 응답자 {total}명 · 자료: {mr.XLSX.name}",
         size=9.5, color=MUTED, after=10)
    if mr.SIMULATED:
        note_box(doc, "**가상 응답이에요.** 이 보고서의 숫자는 실제 사람이 아니라 실습을 위해 자동으로 만들어 구글폼에 제출한 "
                      "응답에서 나왔어요. 기획 판단의 근거로 쓰지 말고, 실제 설문을 받은 뒤 다시 만들어야 해요.")
    para(doc, "웹 리포트(report.html)의 그래프 대신 결과 숫자를 표로 넣었어요. 비율은 응답자 수 기준이고, "
              "여러 개를 고르는 문항은 합이 100%를 넘어요.", size=9.5, color=MUTED, after=6)

    # 1. 한눈에 보기
    heading(doc, "1. 한눈에 보기", 1)
    c5, c6, c8 = t[5]["counts"], t[6]["counts"], t[8]["counts"]
    m5 = sum(int(k) * v for k, v in c5.items()) / (total or 1)
    rows = [
        ("응답자", f"{total}명"),
        ("이용 의향 평균 (5점 만점)", f"{m5:.1f}점"),
        ("이용 의향 4~5점", pct(c5["4"] + c5["5"], total)),
        ("돈을 내고 쓰겠다", pct(total - c6["돈을 내고 쓰지는 않겠다"], total)),
        ("러닝 카드 공유 의향 (①·②)", pct(c8["꼭 공유할 것 같다"] + c8["마음에 들면 공유할 것 같다"], total)),
    ]
    table(doc, ["지표", "값"], rows, [11, 6], ["l", "r"])

    # 2. 인사이트
    heading(doc, "2. 인사이트 5가지", 1)
    para(doc, "아래 숫자를 바탕으로 뽑은 핵심 발견이에요.", size=9.5, color=MUTED)
    for i, (title, ev, act) in enumerate(mr.insights(t, answers, total, free), 1):
        heading(doc, f"{i}. {plain(title)}", 3)
        table(doc, ["구분", "내용"], [("근거", plain(ev)), ("앱 반영", plain(act))], [2.6, 14.4])  # 제목은 keep_with_next

    # 3. 대표 그룹
    segs = mr.segments(answers) if set(mr.PROFILE) <= mr.PRESENT else []
    if segs:
        heading(doc, f"3. 대표 그룹 {len(segs)}개", 1)
        para(doc, "응답자를 동행과 사는 곳으로 묶었어요. 해외 → 가족 → 혼자 → 그 밖의 순서로, 먼저 맞는 그룹 하나에만 들어가요. "
                  "그룹 안의 %는 그 그룹 인원 기준이에요.", size=9.5, color=MUTED)
        table(doc, ["그룹", "묶은 기준", "인원", "비율"],
              [(name, rule, f"{len(m)}명", pct(len(m), total)) for name, rule, m in segs],
              [5.2, 7.6, 2, 2.2], ["l", "l", "r", "r"])

        for name, rule, m in segs:
            n = len(m)

            def top(q, k=2):
                return " · ".join(f"{x} {pct(v, n)}" for x, v in mr.mode(m, q, k))

            pain, want = mr.mode(m, 4)[0], mr.mode(m, 7)[0]
            fr = [a[10] for a in m if a[10]]
            rows = [
                ("비율", f"{pct(n, total)} ({n}명)"),
                ("동행", top(11)), ("나이대", top(12)), ("이동 수단", top(13)),
                ("가장 큰 불편", f"**{pain[0]}** {pct(pain[1], n)}"),
                ("가장 원하는 기능", f"**{want[0]}** {pct(want[1], n)}"),
                ("이용 의향", f"평균 {mean5(m):.1f}점"),
            ]
            if fr:
                rows.append(("대표 답변", f"“{sorted(dict.fromkeys(fr), key=lambda x: -fr.count(x))[0]}”"))
            heading(doc, name, 3)
            kv_table(doc, rows)

        # 그룹별 기능 우선순위
        heading(doc, "그룹별 앱 기능 우선순위", 2)
        para(doc, "각 기능이 필요하다는 신호(아래 표의 답)를 보인 사람이 그룹 안에서 몇 %인지로 순위를 매겼어요. "
                  "점수가 같으면 같은 순위이고, 칠한 칸이 그 그룹의 1~3위예요.", size=9.5, color=MUTED)
        ranked = [(name, mr.feature_scores(m)) for name, _, m in segs]
        rows, hot = [], set()
        for i, (no, fname, tier, _, _) in enumerate(mr.FEATURES):
            r = [f"{no}. {fname} ({tier})"]
            for j, (_, sc) in enumerate(ranked, 1):
                rk = mr.rank_of(sc, no)
                v = [x[3] for x in sc if x[0] == no][0]
                r.append(f"{rk}위 · {v:.0f}%")
                if rk <= 3:
                    hot.add((i, j))
            rows.append(r)
        short = {"해외에서 온 여행자": "해외", "아이·부모님과 온 가족": "가족", "혼자 온 여행자": "혼자", "둘이·여럿이 온 커플·친구": "커플·친구"}
        w_first = 17 - 2.6 * len(ranked)
        table(doc, ["기능 (분류)"] + [short.get(nm, nm) for nm, _ in ranked], rows,
              [w_first] + [2.6] * len(ranked), ["l"] + ["c"] * len(ranked), hot=hot, size=9)
        heading(doc, "점수 매긴 방법", 3)
        table(doc, ["기능", "필요 신호로 본 답"], [(f"{no}. {nm}", desc) for no, nm, _, _, desc in mr.FEATURES],
              [5.6, 11.4], size=9)

    # 4. 문항별 결과
    heading(doc, "4. 문항별 결과", 1)
    for n in mr.questions():
        title, kind, _ = mr.Q[n]
        items = mr.ordered_items(n, t[n]["counts"])
        unit = "여러 개 고르기 · 응답자 중 고른 비율" if kind == "many" else "응답 비율"
        heading(doc, f"{n}. {title}", 2)
        para(doc, f"{unit} · 응답자 {total}명", size=9, color=MUTED).paragraph_format.keep_with_next = True
        rows = [(mr.label_of(n, k), f"{v}명", pct(v, total)) for k, v in items]
        if kind != "many":
            rows.append(("합계", f"{sum(v for _, v in items)}명", pct(sum(v for _, v in items), total)))
        table(doc, ["보기", "응답 수", "비율"], rows, [11.4, 2.8, 2.8], ["l", "r", "r"], keep_all=True)
        for k, line in enumerate(A[n]):
            p = para(doc, "", after=2)
            if k == 0:
                add_rich(p, "분석  ", size=10, bold=True, color=RGBColor(0xC2, 0x55, 0x2D))
            add_rich(p, plain(line), size=10)
            p.paragraph_format.keep_with_next = k < len(A[n]) - 1
        if t[n]["others"]:
            para(doc, "기타로 적은 답: " + " / ".join(t[n]["others"]), size=9, color=MUTED)

    heading(doc, f'10. "이런 게 있으면 좋겠다" 자유 답변 ({len(free)}개, 비슷한 내용끼리 묶음)', 2)
    rows = []
    for name, texts in mr.themes(free):
        uniq = dict.fromkeys(texts)
        ex = " / ".join(f"{x}" + (f" (×{texts.count(x)})" if texts.count(x) > 1 else "") for x in uniq)
        rows.append((name, f"{len(texts)}개", pct(len(texts), len(free)), ex))
    table(doc, ["주제", "개수", "비율", "답변"], rows, [3.4, 1.6, 1.6, 10.4], ["l", "r", "r", "l"], size=9)

    # 5. 페르소나
    heading(doc, "5. 페르소나", 1)
    para(doc, "docs/페르소나.md의 가상 페르소나 4명이에요. 그룹 규칙으로 응답자를 나눠 '근거' 칸에 숫자를 채웠어요. "
              "한 사람이 여러 그룹에 들어갈 수도, 어느 그룹에도 안 들어갈 수도 있어요.", size=9.5, color=MUTED)
    rules = persona_rules()
    members = mr.group_members(answers)
    table(doc, ["그룹", "설문에서 이렇게 나눠요", "페르소나", "인원", "비율"],
          [(f"{k}. {v[0]}", v[1], v[2], f"{len(members[k])}명", pct(len(members[k]), total)) for k, v in rules.items()],
          [3.6, 7.6, 1.8, 1.8, 2.2], ["l", "l", "l", "r", "r"], size=9)
    for code, title, rows in read_personas():
        heading(doc, f"{code}. {title}", 2)
        rows = [(k, evidence(code, members[code], answers, total) if k.startswith("근거") else v) for k, v in rows]
        kv_table(doc, rows)

    para(doc, f"자료: 구글폼 응답 엑셀({mr.XLSX.name}) · survey/make_docx.py로 만든 문서예요.", size=8.5, color=MUTED, after=0)
    doc.save(OUT)
    print(f"{mr.XLSX.name}의 응답 {total}개로 {OUT.name}을 만들었어요.")


if __name__ == "__main__":
    build()
