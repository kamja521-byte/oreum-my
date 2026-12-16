"""설문 응답 엑셀로 문항별 집계 엑셀(report.xlsx)을 만든다.

    python survey/make_xlsx.py [응답 엑셀 경로]

- 문항마다 시트 하나: 집계 표(보기 · 응답 수 · 비율)와 그 표에 연결된 차트.
- 응답 수(파란 글씨)를 고치면 비율 수식과 차트가 함께 바뀐다.
- 집계 방법은 report.html과 같다(survey/make_report.py의 함수를 그대로 쓴다).
"""
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, DoughnutChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.chart.shapes import GraphicalProperties
from openpyxl.drawing.line import LineProperties
from openpyxl.chart.series import DataPoint
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

sys.path.insert(0, str(Path(__file__).parent))
import make_report as mr  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "report.xlsx"

FONT = "Arial"
BLUE = "0000FF"        # 고칠 수 있는 입력값
SERIES = "257DE0"      # 리포트와 같은 한 가지 색
SLOTS = ["257DE0", "F47230", "00B894", "F2A600", "EE7FAC", "8A8F98"]  # 원형 차트 보기 색 (리포트와 같은 순서)
HEAD_FILL = PatternFill("solid", fgColor="EEF1F5")
LINE = Side(style="thin", color="D5DAE0")
BOX = Border(top=LINE, bottom=LINE, left=LINE, right=LINE)

TYPE_NAME = {"one": "하나만 고르기", "many": "여러 개 고르기", "scale": "1~5점 고르기"}


def f(bold=False, size=10, color="191919", italic=False):
    return Font(name=FONT, bold=bold, size=size, color=color, italic=italic)


def write_table(ws, items, kind, total, start=5):
    """A:보기, B:응답 수(입력), C:비율(수식). 반환: (첫 행, 마지막 행, 응답자 수 셀)."""
    ws.cell(row=start - 1, column=1, value="보기")
    ws.cell(row=start - 1, column=2, value="응답 수 (명)")
    ws.cell(row=start - 1, column=3, value="비율")
    for c in range(1, 4):
        cell = ws.cell(row=start - 1, column=c)
        cell.font = f(bold=True)
        cell.fill = HEAD_FILL
        cell.border = BOX
        cell.alignment = Alignment(horizontal="center" if c > 1 else "left", vertical="center")

    first, last = start, start + len(items) - 1
    sum_row, base_row = last + 1, last + 2
    base = f"$B${base_row}"
    for i, (label, n) in enumerate(items):
        r = start + i
        ws.cell(row=r, column=1, value=label).font = f()
        b = ws.cell(row=r, column=2, value=n)
        b.font = f(color=BLUE)
        b.number_format = "0"
        c = ws.cell(row=r, column=3, value=f"=IF({base}=0,0,B{r}/{base})")
        c.font = f()
        c.number_format = "0%"
        for col in range(1, 4):
            ws.cell(row=r, column=col).border = BOX

    ws.cell(row=sum_row, column=1, value="응답 수 합계").font = f(bold=True)
    s = ws.cell(row=sum_row, column=2, value=f"=SUM(B{first}:B{last})")
    s.font = f(bold=True)
    s.number_format = "0"
    ws.cell(row=base_row, column=1, value="비율의 기준 (응답자 수)").font = f(bold=True)
    if kind == "many":
        # 여러 개 고르기는 한 사람이 여러 번 세어지므로 응답자 수를 따로 둔다
        b = ws.cell(row=base_row, column=2, value=total)
        b.font = f(bold=True, color=BLUE)
        ws.cell(row=base_row + 1, column=1,
                value="여러 개를 고를 수 있어서 비율 합이 100%를 넘어요. 응답자 수는 직접 고쳐요.").font = f(size=9, color="666666")
    else:
        b = ws.cell(row=base_row, column=2, value=f"=B{sum_row}")
        b.font = f(bold=True)
        ws.cell(row=base_row + 1, column=1, value="하나만 고르므로 응답 수 합계와 같아요.").font = f(size=9, color="666666")
    b.number_format = "0"
    for r in (sum_row, base_row):
        for col in (1, 2):
            ws.cell(row=r, column=col).border = BOX
    return first, last


def make_chart(kind_chart, ws, first, last, title):
    cats = Reference(ws, min_col=1, min_row=first, max_row=last)
    data = Reference(ws, min_col=2, min_row=first - 1, max_row=last)  # 머리글 포함 = 계열 이름

    if kind_chart == "donut":
        ch = DoughnutChart(holeSize=55)
        ch.add_data(data, titles_from_data=True)
        ch.set_categories(cats)
        s = ch.series[0]
        for i in range(last - first + 1):
            pt = DataPoint(idx=i)
            pt.graphicalProperties.solidFill = SLOTS[min(i, len(SLOTS) - 1)]
            pt.graphicalProperties.line.solidFill = "FFFFFF"
            s.dPt.append(pt)
        s.dLbls = DataLabelList()
        s.dLbls.showPercent = True
        s.dLbls.showVal = False
        s.dLbls.showCatName = False
        s.dLbls.showSerName = False
        s.dLbls.showLeaderLines = False
        s.dLbls.showLegendKey = False
        ch.legend.position = "r"
        ch.legend.overlay = False
        ch.width, ch.height = 16, 9
    else:
        ch = BarChart()
        ch.type = "bar" if kind_chart == "bar" else "col"
        ch.add_data(data, titles_from_data=True)
        ch.set_categories(cats)
        ch.gapWidth = 60
        s = ch.series[0]
        s.graphicalProperties.solidFill = SERIES
        s.graphicalProperties.line.noFill = True
        s.dLbls = DataLabelList()
        s.dLbls.showVal = True
        s.dLbls.showCatName = False
        s.dLbls.showSerName = False
        s.dLbls.showLegendKey = False
        s.dLbls.showPercent = False
        s.dLbls.position = "outEnd"
        ch.legend = None
        ch.y_axis.title = "응답 수 (명)"
        ch.y_axis.title.overlay = False
        ch.y_axis.majorGridlines.spPr = GraphicalProperties(ln=LineProperties(solidFill="E3E6EA"))
        ch.y_axis.number_format = "0"
        ch.x_axis.delete = False
        ch.y_axis.delete = False
        if kind_chart == "bar":
            ch.x_axis.scaling.orientation = "maxMin"  # 표와 같은 순서로 위에서부터
            ch.y_axis.crosses = "max"                  # 숫자 축은 아래에 그대로
        n = last - first + 1
        ch.width = 18
        ch.height = max(7.5, 1.0 * n + 3) if kind_chart == "bar" else 9
    ch.title = title
    ch.title.overlay = False
    ch.roundedCorners = False
    return ch


def question_sheet(wb, n, data, total):
    title, kind, _ = mr.Q[n]
    ws = wb.create_sheet(f"{n}번")
    ws.sheet_view.showGridLines = False
    ws["A1"] = f"{n}. {title}"
    ws["A1"].font = f(bold=True, size=13)
    ws["A2"] = f"{TYPE_NAME[kind]} · 응답자 {total}명 · 파란 숫자를 고치면 비율과 차트가 바뀌어요"
    ws["A2"].font = f(size=9, color="666666")

    items = [(mr.label_of(n, k), v) for k, v in mr.ordered_items(n, data["counts"])]
    first, last = write_table(ws, items, kind, total)
    chart = make_chart(mr.CHART.get(n, "bar"), ws, first, last, f"{n}. {title}")
    ws.add_chart(chart, "E4")

    if data["others"]:
        r = last + 5
        ws.cell(row=r, column=1, value="'기타'에 적힌 답").font = f(bold=True)
        for i, t in enumerate(data["others"], 1):
            ws.cell(row=r + i, column=1, value=t).font = f(size=9)

    ws.column_dimensions["A"].width = max(18, min(48, max(len(x[0]) for x in items) * 1.7))
    ws.column_dimensions["B"].width = 13
    ws.column_dimensions["C"].width = 9
    return ws


def free_sheet(wb, free):
    ws = wb.create_sheet("10번 자유 답변")
    ws.sheet_view.showGridLines = False
    ws["A1"] = '10. "이런 게 있으면 좋겠다" 자유 답변 (비슷한 내용끼리 묶음)'
    ws["A1"].font = f(bold=True, size=13)
    ws["A2"] = f"주관식이라 리포트처럼 낱말로 주제를 묶어 셌어요 · 답변 {len(free)}개 · 파란 숫자를 고치면 차트가 바뀌어요"
    ws["A2"].font = f(size=9, color="666666")
    groups_ = mr.themes(free)
    items = [(name, len(v)) for name, v in groups_]
    first, last = write_table(ws, items, "one", len(free))
    ws.add_chart(make_chart("bar", ws, first, last, "10. 자유 답변 주제"), "E4")

    r = last + 5
    ws.cell(row=r, column=1, value="주제별 답변").font = f(bold=True)
    for name, texts in groups_:
        r += 1
        ws.cell(row=r, column=1, value=name).font = f(bold=True, size=9)
        for t in dict.fromkeys(texts):
            r += 1
            cnt = texts.count(t)
            ws.cell(row=r, column=1, value=f"· {t}" + (f" (×{cnt})" if cnt > 1 else "")).font = f(size=9)
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 13
    ws.column_dimensions["C"].width = 9


def summary_sheet(wb, total, sheets, source):
    ws = wb.active
    ws.title = "요약"
    ws.sheet_view.showGridLines = False
    ws["A1"] = "런스테이션 제주 설문 집계"
    ws["A1"].font = f(bold=True, size=14)
    ws["A2"] = f"응답자 {total}명 · 자료: {source} · survey/make_xlsx.py로 만든 파일"
    ws["A2"].font = f(size=9, color="666666")
    if mr.SIMULATED:
        ws["A4"] = ("가상 응답이에요. 실제 사람이 아니라 실습을 위해 자동으로 만들어 구글폼에 제출한 응답을 센 숫자예요. "
                    "기획 판단의 근거로 쓰지 말고, 실제 설문을 받은 뒤 다시 만들어야 해요.")
        ws["A4"].font = f(bold=True, color="9C5700")
        ws["A4"].fill = PatternFill("solid", fgColor="FFF4E5")
        ws["A4"].alignment = Alignment(wrap_text=True, vertical="top")
        ws.merge_cells("A4:D4")
        ws.row_dimensions[4].height = 44

    ws["A6"] = "보는 법"
    ws["A6"].font = f(bold=True)
    legend = [
        ("파란 숫자", "응답 수. 고쳐도 되는 칸이에요.", BLUE),
        ("검은 숫자", "수식(합계, 비율). 파란 숫자를 고치면 저절로 다시 계산돼요.", "191919"),
        ("차트", "각 시트의 차트는 왼쪽 표의 응답 수 칸에 연결돼 있어요.", "191919"),
    ]
    for i, (k, v, color) in enumerate(legend, 7):
        ws.cell(row=i, column=1, value=k).font = f(bold=True, color=color)
        ws.cell(row=i, column=2, value=v).font = f()

    ws["A11"] = "시트"
    ws["B11"] = "문항"
    for c in ("A11", "B11"):
        ws[c].font = f(bold=True)
        ws[c].fill = HEAD_FILL
    for i, (name, label) in enumerate(sheets, 12):
        a = ws.cell(row=i, column=1, value=name)
        a.hyperlink = f"#'{name}'!A1"
        a.font = Font(name=FONT, size=10, color="257DE0", underline="single")
        ws.cell(row=i, column=2, value=label).font = f()
    ws.column_dimensions["A"].width = 16
    ws.column_dimensions["B"].width = 70
    ws.column_dimensions["C"].width = 4
    ws.column_dimensions["D"].width = 4


def main():
    answers = mr.load()
    total = len(answers)
    t = mr.tally(answers)
    wb = Workbook()
    sheets = []
    for n in mr.questions():
        question_sheet(wb, n, t[n], total)
        sheets.append((f"{n}번", f"{n}. {mr.Q[n][0]}"))
        if n == 9:
            free = [a[10] for a in answers if a.get(10)]
            if free:
                free_sheet(wb, free)
                sheets.append(("10번 자유 답변", '10. "이런 게 있으면 좋겠다" 자유 답변'))
    summary_sheet(wb, total, sheets, mr.XLSX.name)
    wb.move_sheet("요약", offset=-len(wb.sheetnames) + 1)
    wb.calculation.fullCalcOnLoad = True
    wb.save(OUT)
    print(f"{mr.XLSX.name}의 응답 {total}개로 {OUT.name}을 만들었어요 (시트 {len(wb.sheetnames)}개).")


if __name__ == "__main__":
    main()
