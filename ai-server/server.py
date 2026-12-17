"""런스테이션 제주 · 내 컴퓨터에서 AI 추천을 시험하는 테스트 서버

    python ai-server/server.py        → http://localhost:8787

- 사이트 파일을 그대로 보여 주고, 대화 화면의 질문을 POST /api/agent 로 받아요.
- 질문마다 이 컴퓨터의 Claude Code(claude 명령)를 하위 에이전트로 한 번 띄워요.
  하위 에이전트는 prompts/system-prompt.md를 지시로 받고, data/ 의 JSON만 보고 답해요.
  도구·인터넷·MCP는 모두 끈 채로 돌려서, 함께 넘긴 데이터 밖으로 나가지 못해요.
- 돌아온 답의 스테이션·코스·가게 id가 data/ 에 실제로 있는지 서버가 다시 확인하고,
  없는 것은 빼고 notes에 적어요. 화면에 보여 줄 이름·거리·가격은 데이터에서 채워요.
- API 키는 쓰지 않아요. claude 명령에 로그인된 계정으로 돌아가요(질문마다 조금씩 사용량이 들어요).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROMPT = ROOT / 'prompts' / 'system-prompt.md'
DATA_FILES = ['stations', 'courses', 'places', 'trip', 'weather', 'weather_rules']
PORT = int(os.environ.get('PORT', '8787'))
MODEL = os.environ.get('AGENT_MODEL', 'sonnet')
TIMEOUT = 150  # 초


def load_data():
    return {name: json.loads((ROOT / 'data' / f'{name}.json').read_text(encoding='utf-8')) for name in DATA_FILES}


def ask_subagent(message, data):
    """claude 명령을 하위 에이전트로 띄워 한 번 답을 받아요."""
    claude = shutil.which('claude')
    if not claude:
        raise RuntimeError('claude 명령을 찾지 못했어요. Claude Code가 설치되어 있는지 확인해 주세요.')
    user_turn = (
        '아래는 이번 요청에 쓸 데이터예요. 이 안에서만 골라 주세요.\n\n'
        + '\n\n'.join(f'### data/{k}.json\n```json\n{json.dumps(v, ensure_ascii=False)}\n```' for k, v in data.items())
        + f'\n\n### 여행자가 한 말\n{message}\n\n지시문 6장의 JSON 하나만 돌려주세요.'
    )
    cmd = [claude, '-p',
           '--system-prompt-file', str(PROMPT),
           '--tools', '',              # 파일 읽기·명령 실행·검색 도구를 모두 꺼요
           '--strict-mcp-config',      # 연결된 MCP 서버도 쓰지 않아요
           '--no-session-persistence',
           '--output-format', 'json',
           '--model', MODEL]
    # 빈 임시 폴더에서 돌려 프로젝트 파일이나 설정을 따로 읽지 않게 해요
    with tempfile.TemporaryDirectory(prefix='runstation-agent-') as cwd:
        proc = subprocess.run(cmd, input=user_turn, capture_output=True, text=True,
                              encoding='utf-8', timeout=TIMEOUT, cwd=cwd)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout or '하위 에이전트가 멈췄어요').strip()[:400])
    outer = json.loads(proc.stdout)
    if outer.get('is_error'):
        raise RuntimeError(str(outer.get('result'))[:400])
    text = outer.get('result', '').strip()
    text = re.sub(r'^```(?:json)?\s*|\s*```$', '', text)  # 코드 블록 표시가 붙어 오면 떼요
    start, end = text.find('{'), text.rfind('}')
    return json.loads(text[start:end + 1]), outer.get('total_cost_usd')


def check_and_fill(ans, data):
    """AI가 고른 id가 데이터에 있는지 확인하고, 화면에 쓸 값은 데이터에서 채워요."""
    st = {s['id']: s for s in data['stations']['stations']}
    co = {c['id']: c for c in data['courses']['courses']}
    pl = {p['id']: p for p in data['places']['places']}
    notes = list(ans.get('notes') or [])
    out = {'lang': ans.get('lang', 'ko'), 'reply': ans.get('reply', ''), 'guide': ans.get('guide', ''),
           'course': None, 'dinner': [], 'notes': notes}

    c = ans.get('course')
    if c:
        course = co.get(c.get('courseId'))
        ends = {course['a'], course['b']} if course else set()
        if not course:
            notes.append(f"데이터에 없는 코스({c.get('courseId')})라서 코스를 빼고 보여 줘요")
        elif {c.get('from'), c.get('to')} != ends:
            notes.append(f"출발·도착이 코스 양 끝과 달라서 코스를 빼고 보여 줘요 ({c.get('from')} → {c.get('to')})")
        else:
            f, t = st[c['from']], st[c['to']]
            out['course'] = {
                'courseId': course['id'], 'km': course['km'], 'upM': course['upM'], 'toilets': course['toilets'],
                'minutes': c.get('minutes'), 'reasons': c.get('reasons') or [],
                'from': {'id': f['id'], 'name': f['name'], 'icon': f['icon'], 'hours': f['hours']},
                'to': {'id': t['id'], 'name': t['name'], 'icon': t['icon'], 'hours': t['hours'], 'showers': t['showers']},
                'via': course['via'],
            }

    for d in ans.get('dinner') or []:
        p = pl.get(d.get('placeId'))
        if not p:
            notes.append(f"데이터에 없는 가게({d.get('placeId')})라서 뺐어요")
            continue
        out['dinner'].append({'id': p['id'], 'name': p['name'], 'icon': p['icon'], 'kind': p['kind'], 'hours': p['hours'],
                              'won': p['won'], 'menu': p['menu'], 'walkMin': d.get('walkMin'), 'reasons': d.get('reasons') or []})
    return out


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')  # 고친 파일이 바로 보이게
        super().end_headers()

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/api/health':
            return self.send_json(200, {'ok': True, 'model': MODEL})
        return super().do_GET()

    def do_POST(self):
        if self.path != '/api/agent':
            return self.send_json(404, {'error': '없는 주소예요'})
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
            message = str(body.get('message', '')).strip()[:500]
            if not message:
                return self.send_json(400, {'error': '하고 싶은 말을 적어 주세요'})
            t0 = time.time()
            data = load_data()
            raw, cost = ask_subagent(message, data)
            result = check_and_fill(raw, data)
            result['seconds'] = round(time.time() - t0, 1)
            print(f'[agent] {result["seconds"]}s ${cost} · {message[:60]}', flush=True)
            return self.send_json(200, result)
        except subprocess.TimeoutExpired:
            return self.send_json(504, {'error': f'AI가 {TIMEOUT}초 안에 답하지 못했어요. 다시 보내 주세요.'})
        except Exception as e:  # 화면에 이유를 보여 주고, 서버 창에도 남겨요
            print('[agent] error:', e, file=sys.stderr, flush=True)
            return self.send_json(500, {'error': f'AI 답을 받지 못했어요: {e}'})

    def log_message(self, fmt, *args):
        if '/api/' in (args[0] if args else ''):
            super().log_message(fmt, *args)


if __name__ == '__main__':
    if not PROMPT.exists():
        sys.exit(f'지시문이 없어요: {PROMPT}')
    print(f'런스테이션 제주 AI 테스트 서버: http://localhost:{PORT}/#chat  (끄려면 Ctrl+C)', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
