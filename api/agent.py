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

# 앞의 모델부터 써요. 무료 모델은 사람이 몰리면 거절(503)되거나 횟수(429)가 끝나서, 그때는 다음 모델로 넘어가요
MODELS = [m.strip() for m in os.environ.get(
    'AGENT_MODEL', 'gemini-3.5-flash-lite,gemini-3.6-flash,gemini-3.8-flash').split(',') if m.strip()]
BUDGET = 34  # 한 질문에 쓰는 시간(초). 넘으면 화면이 브라우저 방식으로 바로 답해요
resting = {}  # 방금 거절한 모델은 1분 동안 뒤로 미뤄요
ALLOWED = [o.strip() for o in os.environ.get(
    'ALLOWED_ORIGINS', 'https://kamja521-byte.github.io,https://oreum-my.vercel.app,http://localhost:8765').split(',') if o.strip()]
LIMIT, WINDOW = int(os.environ.get('RATE_LIMIT', '20')), 600   # 한 곳에서 10분에 20번까지
SYSTEM = PROMPT.read_text(encoding='utf-8')
DATA = load_data()
DATA_TEXT = data_text(DATA)
KEY = os.environ.get('GEMINI_API_KEY', '').strip()
client = genai.Client(api_key=KEY, http_options=types.HttpOptions(
    api_version='v1beta', retry_options=types.HttpRetryOptions(attempts=1))) if KEY else None
hits = defaultdict(deque)  # 함수가 켜져 있는 동안만 기억해요(가벼운 막이)


def ask_once(model, turn, wait):
    resp = client.models.generate_content(
        model=model,
        contents=[DATA_TEXT, turn],
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM,
            response_mime_type='application/json',
            max_output_tokens=8000,  # 생각하는 데 쓰는 양도 여기에 들어가요
            thinking_config=types.ThinkingConfig(thinking_level='low'),  # 조건 모으기와 고르기라 깊게 생각할 필요가 적어요
            http_options=types.HttpOptions(timeout=int(wait * 1000)),
        ),
    )
    u = resp.usage_metadata
    if u:
        print(f'[agent] {model} in {u.prompt_token_count} cached {u.cached_content_token_count} '
              f'think {u.thoughts_token_count} out {u.candidates_token_count}', flush=True)
    done = resp.candidates[0].finish_reason if resp.candidates else None
    if done != types.FinishReason.STOP or not resp.text:  # 안전 판단으로 막혔거나 답이 중간에 끊긴 경우
        raise RuntimeError(f'답이 끝까지 오지 않았어요: {done} {resp.prompt_feedback}')
    return parse_json(resp.text)


def make_asker(used):
    """질문 하나 동안 쓸 asker. 몰린 모델은 건너뛰고, 정해 둔 시간 안에서만 다시 시도해요."""
    end = time.time() + BUDGET

    def ask(data, turn):
        last = None
        for model in sorted(MODELS, key=lambda m: resting.get(m, 0) > time.time()):  # 쉬는 모델은 맨 뒤로
            left = end - time.time()
            if left < 10:  # Google은 10초보다 짧은 제한 시간을 받지 않아요
                break
            try:
                raw = ask_once(model, turn, min(12, left))
                used.append(model)
                return raw, None
            except errors.APIError as e:
                print(f'[agent] {model} error:', e.code, e.status, e.message, file=sys.stderr, flush=True)
                if e.code not in (404, 429, 500, 503, 504):  # 키가 틀린 것 같은 문제는 모델을 바꿔도 같아요
                    raise
                last = e
            except ValueError as e:  # JSON 모양이 깨진 답이면 모델을 쉬게 하지 않고 다음 모델에게 다시 물어요
                print(f'[agent] {model} bad json:', e, file=sys.stderr, flush=True)
                last = e
                continue
            except httpx2.TimeoutException as e:
                print(f'[agent] {model} timeout', file=sys.stderr, flush=True)
                last = e
            resting[model] = time.time() + 60
        raise last or TimeoutError('시간 안에 답을 받지 못했어요')
    return ask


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
        return self.send_json(200 if ok else 503, {'ok': ok, 'model': MODELS[0]})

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
            t0, used = time.time(), []
            result, _ = answer(message, DATA, body.get('slots'), clean_history(body.get('history')), asked, make_asker(used))
            result['seconds'] = round(time.time() - t0, 1)
            result['engine'], result['model'] = 'api', used[-1]
            return self.send_json(200, result)
        except errors.APIError as e:
            if e.code in (429, 503):  # 모든 모델이 몰렸거나 무료 범위의 횟수를 다 썼을 때
                return self.send_json(429, {'error': 'AI가 지금 바빠요. 조금 뒤에 다시 보내 주세요.'})
            return self.send_json(502, {'error': 'AI 답을 받지 못했어요. 조금 뒤에 다시 보내 주세요.'})
        except httpx2.HTTPError as e:
            print('[agent] connection error:', repr(e), file=sys.stderr, flush=True)
            return self.send_json(504, {'error': 'AI에 닿지 못했어요. 다시 보내 주세요.'})
        except Exception as e:
            print('[agent] error:', repr(e), file=sys.stderr, flush=True)
            return self.send_json(500, {'error': 'AI 답을 정리하지 못했어요. 조금 다르게 다시 말해 주세요.'})
