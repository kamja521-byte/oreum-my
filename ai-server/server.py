"""런스테이션 제주 · 내 컴퓨터에서 AI 추천을 시험하는 테스트 서버

    python ai-server/server.py        → http://localhost:8787

- 사이트 파일을 그대로 보여 주고, 대화 화면의 말을 POST /api/agent 로 받아요.
  화면은 {message, history(지금까지 대화), slots(알아낸 조건), asked(되물은 횟수)}를 보내요.
- 답은 두 가지예요. 꼭 필요한 조건(동네·거리·언제)이 비면 되묻기(type ask, 최대 2번),
  다 모이면 코스와 저녁(type plan). 2번 물은 뒤에는 기본값으로 채워 바로 골라요.
- 체크아웃 날 계획(task checkout)은 비행기 시각·노선이 없으면 몇 번이든 다시 물어요(짐작 금지).
  조건이 모이면 시간표는 화면이 체크아웃 화면과 같은 코드(js/trip.js makePlan)로 계산해요.
- 날씨·동행에 맞춘 활동(task activity)도 AI는 조건만 모으고, 활동 고르기·시간표·금액은
  활동 화면과 같은 코드(js/activity.js plan, 나눠 갔다 만나기는 meetUp)가 계산해요.
- 바람 방향, 예상 시간, 걷는 시간, 강풍·밤길·비 주의는 AI 답을 믿지 않고 서버가 데이터로 다시 계산해요.
- 질문마다 이 컴퓨터의 Claude Code(claude 명령)를 하위 에이전트로 한 번 띄워요.
  하위 에이전트는 prompts/system-prompt.md를 지시로 받고, data/ 의 JSON만 보고 답해요.
  도구·인터넷·MCP는 모두 끈 채로 돌려서, 함께 넘긴 데이터 밖으로 나가지 못해요.
- 돌아온 답의 스테이션·코스·가게 id가 data/ 에 실제로 있는지 서버가 다시 확인하고,
  없는 것은 빼고 notes에 적어요. 화면에 보여 줄 이름·거리·가격은 데이터에서 채워요.
- python ai-server/server.py --subagent 로 열면 claude 명령을 새로 띄우지 않고, Claude Code에서 띄운
  하위 에이전트 하나가 기다리고 있다가 답해요(ai-server/bridge.py).
- API 키는 쓰지 않아요. claude 명령에 로그인된 계정으로 돌아가요(질문마다 조금씩 사용량이 들어요).
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import bridge
from agent_core import MAX_ASKS, PROMPT, ROOT, answer, clean_history, data_text, load_data, parse_json  # noqa: F401

PORT = int(os.environ.get('PORT', '8787'))
MODEL = os.environ.get('AGENT_MODEL', 'sonnet')
TIMEOUT = 150  # 초
WAITING = '--subagent' in sys.argv  # 기다리는 하위 에이전트에게 물어볼지
HOSTS = {f'localhost:{PORT}', f'127.0.0.1:{PORT}'}


def ask_subagent(data, turn):
    """claude 명령을 하위 에이전트로 띄워 한 번 답을 받아요."""
    claude = shutil.which('claude')
    if not claude:
        raise RuntimeError('claude 명령을 찾지 못했어요. Claude Code가 설치되어 있는지 확인해 주세요.')
    cmd = [claude, '-p',
           '--system-prompt-file', str(PROMPT),
           '--tools', '',              # 파일 읽기·명령 실행·검색 도구를 모두 꺼요
           '--strict-mcp-config',      # 연결된 MCP 서버도 쓰지 않아요
           '--no-session-persistence',
           '--output-format', 'json',
           '--model', MODEL]
    # 빈 임시 폴더에서 돌려 프로젝트 파일이나 설정을 따로 읽지 않게 해요
    with tempfile.TemporaryDirectory(prefix='runstation-agent-') as cwd:
        proc = subprocess.run(cmd, input=data_text(data) + '\n\n' + turn, capture_output=True, text=True,
                              encoding='utf-8', timeout=TIMEOUT, cwd=cwd)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout or '하위 에이전트가 멈췄어요').strip()[:400])
    outer = json.loads(proc.stdout)
    if outer.get('is_error'):
        raise RuntimeError(str(outer.get('result'))[:400])
    return parse_json(outer.get('result', '')), outer.get('total_cost_usd')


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
            if WAITING:
                return self.send_json(200, {'ok': bridge.agent_ready(), 'model': 'subagent'})
            return self.send_json(200, {'ok': True, 'model': MODEL})
        return super().do_GET()

    def do_POST(self):
        if self.path != '/api/agent':
            return self.send_json(404, {'error': '없는 주소예요'})
        # 다른 사이트가 몰래 이 서버의 AI에게 말을 걸지 못하게, 이 주소에서 온 말만 받아요
        origin = self.headers.get('Origin')
        if self.headers.get('Host') not in HOSTS or (origin and origin.removeprefix('http://') not in HOSTS):
            return self.send_json(403, {'error': '이 주소에서는 쓸 수 없어요'})
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
            message = str(body.get('message', '')).strip()[:500]
            if not message:
                return self.send_json(400, {'error': '하고 싶은 말을 적어 주세요'})
            t0 = time.time()
            data = load_data()
            try:
                asked = max(0, int(body.get('asked', 0)))
            except (TypeError, ValueError):
                asked = 0
            result, cost = answer(message, data, body.get('slots'), clean_history(body.get('history')), asked,
                                  bridge.ask_waiting_agent if WAITING else ask_subagent)
            result['seconds'] = round(time.time() - t0, 1)
            print(f'[agent] {result["type"]} {result["seconds"]}s ${cost} · {message[:60]}', flush=True)
            return self.send_json(200, result)
        except (subprocess.TimeoutExpired, TimeoutError):
            return self.send_json(504, {'error': f'AI가 {bridge.WAIT_REPLY if WAITING else TIMEOUT}초 안에 답하지 못했어요. 다시 보내 주세요.'})
        except Exception as e:  # 화면에 이유를 보여 주고, 서버 창에도 남겨요
            print('[agent] error:', e, file=sys.stderr, flush=True)
            return self.send_json(500, {'error': f'AI 답을 받지 못했어요: {e}'})

    def log_message(self, fmt, *args):
        if '/api/' in (args[0] if args else ''):
            super().log_message(fmt, *args)


if __name__ == '__main__':
    if not PROMPT.exists():
        sys.exit(f'지시문이 없어요: {PROMPT}')
    if WAITING:
        bridge.reset()
    print(f'런스테이션 제주 AI 테스트 서버: http://localhost:{PORT}/#chat  (끄려면 Ctrl+C)', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
