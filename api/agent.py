"""런스테이션 제주 · 공개 사이트(GitHub Pages)용 AI 대화 함수 (Vercel)

    POST /api/agent   {message, history, slots, asked}  → 로컬 AI 서버와 같은 모양의 답
    GET  /api/agent   → {ok: true} (화면이 연결되는지 확인할 때)

- 판단·검증 규칙은 ai-server/agent_core.py를 그대로 같이 써요. 여기서는 AI를 Gemini API로 부르기만 해요.
- API 키는 Vercel 환경 변수 GEMINI_API_KEY에만 두고, 사이트 코드에는 넣지 않아요.
- 지시문(prompts/system-prompt.md)과 data/ JSON은 질문마다 같아서 앞에 두고, 바뀌는 대화는 맨 뒤에 붙여요.
- 무료 범위로 쓰면 보낸 말이 Google 제품 개선에 쓰일 수 있어요. 그래서 대화창에 개인정보를 적지 말라고 알려 줘요.
- 함부로 쓰이지 않게: 허용한 사이트에서 온 요청만 받고, 말 길이·대화 길이를 자르고,
  같은 곳에서 짧은 시간에 너무 많이 보내면 잠시 막아요.
"""
import json
import os
import sys
import time
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'ai-server'))
import httpx2  # noqa: E402
from google import genai  # noqa: E402
from google.genai import errors, types  # noqa: E402
from agent_core import PROMPT, answer, clean_history, data_text, load_data, parse_json  # noqa: E402

MODEL = os.environ.get('AGENT_MODEL', 'gemini-3.8-flash')
ALLOWED = [o.strip() for o in os.environ.get(
    'ALLOWED_ORIGINS', 'https://kamja521-byte.github.io,https://oreum-my.vercel.app,http://localhost:8765').split(',') if o.strip()]
LIMIT, WINDOW = int(os.environ.get('RATE_LIMIT', '20')), 600   # 한 곳에서 10분에 20번까지
SYSTEM = PROMPT.read_text(encoding='utf-8')
DATA = load_data()
DATA_TEXT = data_text(DATA)
KEY = os.environ.get('GEMINI_API_KEY', '').strip()
# 한 질문에 AI를 두 번 부를 수도 있어서, 함수 제한(60초) 안에 끝나게 한 번에 25초까지만 기다려요
client = genai.Client(api_key=KEY, http_options=types.HttpOptions(
    api_version='v1beta', timeout=25000, retry_options=types.HttpRetryOptions(attempts=1))) if KEY else None
hits = defaultdict(deque)  # 함수가 켜져 있는 동안만 기억해요(가벼운 막이)


def ask_gemini(data, turn):
    resp = client.models.generate_content(
        model=MODEL,
        contents=[DATA_TEXT, turn],
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM,
            response_mime_type='application/json',
            max_output_tokens=8000,  # 생각하는 데 쓰는 양도 여기에 들어가요
            thinking_config=types.ThinkingConfig(thinking_level='low'),  # 조건 모으기와 고르기라 깊게 생각할 필요가 적어요
        ),
    )
    u = resp.usage_metadata
    if u:
        print(f'[agent] in {u.prompt_token_count} cached {u.cached_content_token_count} '
              f'think {u.thoughts_token_count} out {u.candidates_token_count}', flush=True)
    done = resp.candidates[0].finish_reason if resp.candidates else None
    if done != types.FinishReason.STOP or not resp.text:  # 안전 판단으로 막혔거나 답이 중간에 끊긴 경우
        raise RuntimeError(f'답이 끝까지 오지 않았어요: {done} {resp.prompt_feedback}')
    return parse_json(resp.text), None


class handler(BaseHTTPRequestHandler):
    def origin(self):
        o = self.headers.get('Origin', '')
        return o if o in ALLOWED else ''

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        if self.origin():
            self.send_header('Access-Control-Allow-Origin', self.origin())
            self.send_header('Vary', 'Origin')
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        if self.origin():
            self.send_header('Access-Control-Allow-Origin', self.origin())
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Access-Control-Max-Age', '86400')
            self.send_header('Vary', 'Origin')
        self.end_headers()

    def do_GET(self):
        ok = client is not None
        return self.send_json(200 if ok else 503, {'ok': ok, 'model': MODEL})

    def do_POST(self):
        if not self.origin():
            return self.send_json(403, {'error': '허용한 사이트에서만 쓸 수 있어요'})
        if client is None:
            return self.send_json(503, {'error': 'AI가 아직 연결되지 않았어요.'})
        ip = (self.headers.get('X-Forwarded-For') or self.client_address[0]).split(',')[0].strip()
        now, q = time.time(), hits[ip]
        while q and q[0] < now - WINDOW:
            q.popleft()
        if len(q) >= LIMIT:
            return self.send_json(429, {'error': '잠깐 쉬었다가 다시 보내 주세요. 짧은 시간에 너무 많이 보냈어요.'})
        q.append(now)
        try:
            size = int(self.headers.get('Content-Length', 0))
            if size > 20000:
                return self.send_json(413, {'error': '보낸 내용이 너무 길어요'})
            body = json.loads(self.rfile.read(size) or b'{}')
            message = str(body.get('message', '')).strip()[:500]
            if not message:
                return self.send_json(400, {'error': '하고 싶은 말을 적어 주세요'})
            try:
                asked = min(max(0, int(body.get('asked', 0))), 5)
            except (TypeError, ValueError):
                asked = 0
            t0 = time.time()
            result, _ = answer(message, DATA, body.get('slots'), clean_history(body.get('history')), asked, ask_gemini)
            result['seconds'] = round(time.time() - t0, 1)
            result['engine'] = 'api'
            return self.send_json(200, result)
        except errors.APIError as e:
            print('[agent] api error:', e.code, e.status, e.message, file=sys.stderr, flush=True)
            if e.code == 429:  # 무료 범위의 횟수를 다 썼거나 한꺼번에 몰렸을 때
                return self.send_json(429, {'error': 'AI가 지금 바빠요. 조금 뒤에 다시 보내 주세요.'})
            return self.send_json(502, {'error': 'AI 답을 받지 못했어요. 조금 뒤에 다시 보내 주세요.'})
        except httpx2.HTTPError as e:
            print('[agent] connection error:', repr(e), file=sys.stderr, flush=True)
            return self.send_json(504, {'error': 'AI에 닿지 못했어요. 다시 보내 주세요.'})
        except Exception as e:
            print('[agent] error:', repr(e), file=sys.stderr, flush=True)
            return self.send_json(500, {'error': 'AI 답을 정리하지 못했어요. 조금 다르게 다시 말해 주세요.'})
