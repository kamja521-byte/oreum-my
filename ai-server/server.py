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
- API 키는 쓰지 않아요. claude 명령에 로그인된 계정으로 돌아가요(질문마다 조금씩 사용량이 들어요).
"""
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROMPT = ROOT / 'prompts' / 'system-prompt.md'
DATA_FILES = ['stations', 'courses', 'places', 'trip', 'weather', 'weather_rules']
PORT = int(os.environ.get('PORT', '8787'))
MODEL = os.environ.get('AGENT_MODEL', 'sonnet')
TIMEOUT = 150  # 초
KST = timezone(timedelta(hours=9))

# 대화로 모으는 조건 (prompts/system-prompt.md 0장)
# run: 오늘 달릴 코스와 저녁 / checkout: 체크아웃 날 짐·샤워·공항 계획
TASKS = {
    'run': {'ask': ('area', 'km', 'time', 'dinner', 'party'), 'required': ('area', 'km', 'time'), 'hard': ()},
    # 비행기 시각과 노선은 틀리면 비행기를 놓쳐요. 기본값 없이 되묻기 횟수와 관계없이 계속 물어요
    'checkout': {'ask': ('flight', 'flightType', 'area', 'checkout', 'km', 'shoes'),
                 'required': ('flight', 'flightType', 'area'), 'hard': ('flight', 'flightType')},
}
TASKS['activity'] = {'ask': ('area', 'who', 'kid', 'stroller', 'wants', 'start', 'hours'),
                     'required': ('area', 'who', 'wants'), 'hard': ()}
ASK_KEYS = TASKS['run']['ask']
REQUIRED = TASKS['run']['required']
HARD_ASK = {
    'ko': '비행기 출발 시각과 국내선·국제선인지 알려 주세요. 이 두 가지는 짐작하지 않고 꼭 여쭤봐요.',
    'en': 'What time is your flight, and is it domestic or international? I never guess these two.',
    'zh': '請告訴我班機起飛時間，以及是國內線還是國際線。這兩項我不會用猜的。',
}
HHMM = re.compile(r'^([01]?\d|2[0-3]):([0-5]\d)$')
MAX_ASKS = 2          # 되묻기는 최대 2번
KMS = (2.5, 4, 8)     # 짧게·보통·길게
PACE = {2.5: 7.0, 4: 6.5, 8: 6.0}  # 1km당 분 (js/routes.js와 같은 값)
DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서']


def load_data():
    return {name: json.loads((ROOT / 'data' / f'{name}.json').read_text(encoding='utf-8')) for name in DATA_FILES}


def now_kst():
    return datetime.now(KST)


def clean_slots(raw, data):
    """조건(slots)에서 데이터에 있는 값만 남겨요."""
    raw = raw if isinstance(raw, dict) else {}
    areas = {a['id'] for a in data['stations']['areas']}
    kinds = {p['kind'] for p in data['places']['places']}
    out = {}
    if raw.get('area') in areas:
        out['area'] = raw['area']
    try:
        km = float(raw.get('km'))
        if km in KMS:
            out['km'] = int(km) if km.is_integer() else km
    except (TypeError, ValueError):
        pass
    if raw.get('time') in ('day', 'night'):
        out['time'] = raw['time']
    if raw.get('dinner') in ('want', 'none'):
        out['dinner'] = raw['dinner']
    ks = [k for k in (raw.get('kinds') or []) if k in kinds] if isinstance(raw.get('kinds'), list) else []
    if ks:
        out['kinds'] = ks[:3]
    try:
        party = int(raw.get('party'))
        if 1 <= party <= 20:
            out['party'] = party
    except (TypeError, ValueError):
        pass
    if isinstance(raw.get('rain'), bool):
        out['rain'] = raw['rain']
    if raw.get('task') in TASKS:
        out['task'] = raw['task']
    for k in ('flight', 'checkout'):
        m = HHMM.match(str(raw.get(k) or '').strip())
        if m:
            out[k] = f'{int(m.group(1)):02d}:{m.group(2)}'
    if raw.get('flightType') in ('domestic', 'international'):
        out['flightType'] = raw['flightType']
    if isinstance(raw.get('shoes'), bool):
        out['shoes'] = raw['shoes']
    # activity: 날씨·동행에 맞춰 일정 바꾸기
    if raw.get('who') in ('solo', 'pair', 'family'):
        out['who'] = raw['who']
    if raw.get('kid') in ('0-3', '4-7', '8-12'):
        out['kid'] = raw['kid']
    for k in ('stroller', 'split'):
        if isinstance(raw.get(k), bool):
            out[k] = raw[k]
    wants = [w for w in (raw.get('wants') or []) if w in ('run', 'walk', 'sea')] if isinstance(raw.get('wants'), list) else []
    if wants:
        out['wants'] = list(dict.fromkeys(wants))
    if raw.get('sky') in ('today', 'rain', 'strong', 'storm'):
        out['sky'] = raw['sky']
    try:
        start = float(raw.get('start'))
        if 6 <= start <= 20:
            out['start'] = round(start * 2) / 2
    except (TypeError, ValueError):
        pass
    try:
        hours = float(raw.get('hours'))
        if hours > 0:
            out['hours'] = min((1.5, 2, 3, 4), key=lambda h: abs(h - hours))
    except (TypeError, ValueError):
        pass
    return out


def clean_history(raw):
    items = raw if isinstance(raw, list) else []
    out = []
    for h in items[-12:]:
        if isinstance(h, dict) and h.get('role') in ('user', 'ai') and str(h.get('text', '')).strip():
            out.append({'role': h['role'], 'text': str(h['text']).strip()[:400]})
    return out


def ask_subagent(message, data, slots, history, asked, force_plan=False):
    """claude 명령을 하위 에이전트로 띄워 한 번 답을 받아요."""
    claude = shutil.which('claude')
    if not claude:
        raise RuntimeError('claude 명령을 찾지 못했어요. Claude Code가 설치되어 있는지 확인해 주세요.')
    now = now_kst()
    talk = '\n'.join(f"{'여행자' if h['role'] == 'user' else 'AI'}: {h['text']}" for h in history) or '(처음 하는 말이에요)'
    must = ('\n\n**이번에는 더 묻지 말고 기본값으로 채워 type "plan"으로 고르세요.**'
            if force_plan or asked >= MAX_ASKS else '')
    user_turn = (
        '아래는 이번 요청에 쓸 데이터예요. 이 안에서만 골라 주세요.\n\n'
        + '\n\n'.join(f'### data/{k}.json\n```json\n{json.dumps(v, ensure_ascii=False)}\n```' for k, v in data.items())
        + f"\n\n### 지금 시각 (제주)\n{now:%Y-%m-%d %H:%M} · 해 지는 시각 {data['weather'].get('sunset', '모름')}"
        + f'\n\n### 지금까지 알아낸 조건 (slots, 화면 버튼으로 고른 것 포함)\n{json.dumps(slots, ensure_ascii=False)}'
        + f'\n\n### 되물은 횟수\n{asked}번 (최대 {MAX_ASKS}번)'
        + f'\n\n### 지금까지 대화\n{talk}'
        + f'\n\n### 여행자가 방금 한 말\n{message}'
        + f'{must}\n\n지시문 6장의 JSON 하나만 돌려주세요.'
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


def wind_from_deg(ko_name):
    """"서풍" → 바람이 불어오는 쪽 270° (js/routes.js windFromDeg와 같아요)"""
    name = str(ko_name).removesuffix('풍')
    return DIRS.index(name) * 45 if name in DIRS else 270


def heading(p, q):
    """지도 위 p → q 진행 방향. 북쪽 0°, 동쪽 90° (y는 아래로 커져요)"""
    return (math.degrees(math.atan2(q['x'] - p['x'], -(q['y'] - p['y']))) + 360) % 360


def walk_min(p, q):
    """지도 1칸 25m, 분당 70m, 최소 2분 (지시문 3장)"""
    return max(2, round(math.hypot(q['x'] - p['x'], q['y'] - p['y']) * 25 / 70))


def is_night(slots, data):
    if slots.get('time'):
        return slots['time'] == 'night'
    sunset = data['weather'].get('sunset', '18:00')
    return now_kst().strftime('%H:%M') >= sunset


def check_and_fill(ans, data, slots):
    """AI가 고른 id가 데이터에 있는지 확인하고, 틀리면 안 되는 값은 서버가 데이터로 다시 계산해요."""
    st = {s['id']: s for s in data['stations']['stations']}
    co = {c['id']: c for c in data['courses']['courses']}
    pl = {p['id']: p for p in data['places']['places']}
    W, R = data['weather'], data['weather_rules']
    rain = bool(slots.get('rain')) or W.get('rainChance', 0) >= R['rainChance']
    night = is_night(slots, data)
    party = slots.get('party', 1)
    notes = [str(n) for n in (ans.get('notes') or [])]
    out = {'type': 'plan', 'lang': ans.get('lang', 'ko'), 'reply': ans.get('reply', ''), 'guide': ans.get('guide', ''),
           'course': None, 'dinner': [], 'notes': notes,
           'weather': {'windDir': W.get('windDir'), 'windMs': W.get('windMs'), 'rainChance': W.get('rainChance'), 'rain': rain}}

    c = ans.get('course')
    if c and W.get('windMs', 0) >= R['windStop']:
        notes.append(f"바람이 {W['windMs']}m/s로 강해서(기준 {R['windStop']}m/s) 해안 코스를 빼고 보여 줘요. 오늘은 샤워·짐 보관만 쓰거나 다른 날로 미뤄 주세요")
        c = None
    if c:
        course = co.get(c.get('courseId'))
        ends = {course['a'], course['b']} if course else set()
        if not course:
            notes.append(f"데이터에 없는 코스({c.get('courseId')})라서 코스를 빼고 보여 줘요")
        elif {c.get('from'), c.get('to')} != ends:
            notes.append(f"출발·도착이 코스 양 끝과 달라서 코스를 빼고 보여 줘요 ({c.get('from')} → {c.get('to')})")
        else:
            f, t = st[c['from']], st[c['to']]
            reasons = [x for x in (c.get('reasons') or []) if isinstance(x, dict) and x.get('t')]
            # 바람: 맞바람 쪽으로 골랐으면 출발·도착을 바꿔요
            if W.get('windMs', 0) >= 2:
                downwind = (wind_from_deg(W.get('windDir')) + 180) % 360
                if math.cos(math.radians(heading(f, t) - downwind)) < -0.2:
                    f, t = t, f
                    notes.append('바람을 등지도록 서버가 출발과 도착을 바꿨어요')
            if slots.get('area') and course['area'] != slots['area']:
                notes.append('말씀하신 동네와 다른 동네의 코스예요. 이 동네에 맞는 코스가 없어서 가까운 것을 골랐을 수 있어요')
            if night and course['lit'] != 'all':
                reasons.append({'ok': False, 't': '해 진 뒤에는 어두운 구간이 있어요'})
            if night and course['sidewalk'] == 'partial':
                reasons.append({'ok': False, 't': '인도가 끊기는 구간이 있어요'})
            if rain and not course.get('rainOk', True):
                reasons.append({'ok': False, 't': '비 오면 미끄러운 구간이 있어요'})
            # 예상 시간: 코스 거리에 가장 가까운 단계의 페이스 + 오르막 10m당 30초 + 비 오면 1km당 0.3분
            level = min(KMS, key=lambda k: abs(k - course['km']))
            pace = PACE[level] + (R['rainPaceSlowerMin'] if rain else 0)
            minutes = round(course['km'] * pace + course['upM'] / 10 * 0.5)
            out['course'] = {
                'courseId': course['id'], 'km': course['km'], 'upM': course['upM'], 'toilets': course['toilets'],
                'minutes': minutes, 'reasons': reasons, 'lit': course['lit'],
                'from': {'id': f['id'], 'name': f['name'], 'icon': f['icon'], 'hours': f['hours']},
                'to': {'id': t['id'], 'name': t['name'], 'icon': t['icon'], 'hours': t['hours'], 'showers': t['showers']},
                'via': course['via'],
            }

    if slots.get('dinner') == 'want':
        to = st[out['course']['to']['id']] if out['course'] else None
        limit = 10 if rain else 15
        seen, prev = set(), to
        for d in ans.get('dinner') or []:
            p = pl.get(d.get('placeId'))
            if not p:
                notes.append(f"데이터에 없는 가게({d.get('placeId')})라서 뺐어요")
                continue
            if p['id'] in seen or len(out['dinner']) >= 2:
                continue
            name = p['name']['ko']
            if to and p['area'] != to['area']:
                notes.append(f'{name}은(는) 도착 스테이션과 다른 동네라서 뺐어요')
                continue
            wm = walk_min(to, p) if to else d.get('walkMin')
            if to and wm > limit:
                notes.append(f'{name}은(는) 걸어서 {wm}분이라 너무 멀어서 뺐어요')
                continue
            if rain and p.get('outdoor'):
                notes.append(f'{name}은(는) 바깥 자리라 비 오는 날이라서 뺐어요')
                continue
            if party == 1 and p.get('soloOk') is False:
                notes.append(f'{name}은(는) 혼자 가기 어려운 곳이라 뺐어요')
                continue
            if party >= 3 and p.get('groupOk') is False:
                notes.append(f'{name}은(는) 여럿이 앉기 어려운 곳이라 뺐어요')
                continue
            seen.add(p['id'])
            if prev:  # 둘째 가게는 앞 가게에서 걷는 시간이에요 (js/dinner.js와 같아요)
                wm, prev = walk_min(prev, p), p
            out['dinner'].append({'id': p['id'], 'name': p['name'], 'icon': p['icon'], 'kind': p['kind'], 'hours': p['hours'],
                                  'won': p['won'], 'menu': p['menu'], 'walkMin': wm,
                                  'reasons': [x for x in (d.get('reasons') or []) if isinstance(x, dict) and x.get('t')]})
        if not out['dinner']:
            notes.append('조건에 맞는 저녁 가게를 찾지 못했어요. 도착 스테이션 근처 저녁 일정 다시 짜기로 골라 보세요')
    return out


def answer(message, data, client_slots, history, asked):
    """한 번 묻고, 되묻기(ask)인지 계획(plan)인지에 따라 정리해요."""
    slots = clean_slots(client_slots, data)
    force = False
    W = data['weather']
    for _ in range(2):  # 되물으면 안 되는데 되물으면 한 번만 다시 물어요
        raw, cost = ask_subagent(message, data, slots, history, asked, force)
        got = clean_slots(raw.get('slots'), data)
        task = raw.get('task') if raw.get('task') in TASKS else got.get('task') or slots.get('task') or 'run'
        merged = {**slots, **got, 'task': task}
        spec = TASKS[task]
        lang = raw.get('lang') if raw.get('lang') in HARD_ASK else 'ko'
        missing = [k for k in spec['required'] if k not in merged]
        asks = [k for k in (raw.get('ask') or []) if k in spec['ask'] and k not in merged]

        # 비행기 시각·노선이 비었으면 AI가 무엇을 돌려줬든 계획을 만들지 않고 다시 물어요
        hard = [k for k in spec['hard'] if k not in merged]
        if hard:
            reply = raw.get('reply') if raw.get('type') == 'ask' and raw.get('reply') else HARD_ASK[lang]
            return {'type': 'ask', 'task': task, 'lang': lang, 'reply': reply,
                    'ask': list(dict.fromkeys(hard + asks)), 'slots': merged, 'counted': True}, cost

        if task == 'activity' and merged.get('who') == 'family' and 'kid' not in merged:
            missing.append('kid')  # 아이 나이는 가족일 때 꼭 필요해요
            if raw.get('type') == 'ask' and 'kid' not in asks:
                asks.append('kid')
        if task == 'activity' and merged.get('who') != 'family':
            asks = [k for k in asks if k not in ('kid', 'stroller')]
        if raw.get('type') == 'ask' and asked < MAX_ASKS:
            if task == 'run' and merged.get('dinner') != 'want':
                asks = [k for k in asks if k != 'party']
            if asks or not missing:  # 물을 게 있거나, 관계없는 말이라 짧게 답만 하는 경우
                return {'type': 'ask', 'task': task, 'lang': lang, 'reply': raw.get('reply', ''),
                        'ask': asks, 'slots': merged, 'counted': bool(asks)}, cost
            force = True  # 꼭 필요한 조건이 비었는데 물을 것이 없으면 기본값으로 채워 다시 받아요
            continue
        if raw.get('type') == 'ask':
            force = True
            continue

        if task == 'checkout':
            # 시간표·코스·이동 수단·비용은 화면이 체크아웃 화면과 같은 코드(js/trip.js makePlan)로 계산해요
            defaults = {'area': 'jeju-city', 'checkout': '11:00', 'km': 2.5, 'shoes': False}
            assumed = [k for k in defaults if k not in merged]
            for k, v in defaults.items():
                merged.setdefault(k, v)
            notes = []
            if merged['flight'] <= merged['checkout']:
                notes.append(f"비행기 시각({merged['flight']})이 체크아웃({merged['checkout']})보다 빨라요. 시각을 다시 확인해 주세요")
            return {'type': 'plan', 'task': 'checkout', 'lang': lang, 'reply': raw.get('reply', ''),
                    'slots': merged, 'assumed': assumed, 'notes': notes,
                    'weather': {'windDir': W.get('windDir'), 'windMs': W.get('windMs'), 'rainChance': W.get('rainChance'),
                                'rain': bool(merged.get('rain')) or W.get('rainChance', 0) >= data['weather_rules']['rainChance']}}, cost

        if task == 'activity':
            # 어떤 활동을 고를지, 시간표, 금액은 화면이 활동 화면과 같은 코드(js/activity.js plan, meetUp)로 계산해요
            nxt = now_kst().hour + 1
            defaults = {'area': 'jeju-city', 'who': 'solo', 'wants': ['walk'], 'sky': 'today',
                        'start': min(max(nxt, 6), 20), 'hours': 2}
            if merged.get('who') == 'family':
                defaults['kid'] = '4-7'
            assumed = [k for k in defaults if k not in merged and k != 'sky']
            for k, v in defaults.items():
                merged.setdefault(k, v)
            if merged['who'] == 'family':
                merged.setdefault('stroller', merged['kid'] == '0-3')
            else:
                merged.pop('kid', None)
                merged['stroller'] = False
            if merged['who'] != 'pair' or not {'run', 'walk'} <= set(merged['wants']):
                merged['split'] = False
            return {'type': 'plan', 'task': 'activity', 'lang': lang, 'reply': raw.get('reply', ''),
                    'slots': merged, 'assumed': assumed, 'notes': []}, cost

        merged.setdefault('area', 'jeju-city')
        merged.setdefault('km', 4)
        merged.setdefault('dinner', 'none')
        if 'time' not in merged:
            merged['time'] = 'night' if is_night(merged, data) else 'day'
        out = check_and_fill(raw, data, merged)
        out['task'] = 'run'
        out['slots'] = merged
        out['assumed'] = [k for k in (raw.get('assumed') or []) if k in ASK_KEYS]
        out['assumed'] += [k for k in REQUIRED if k not in slots and k not in got and k not in out['assumed']]
        return out, cost
    raise RuntimeError('AI가 조건을 정리하지 못했어요. 조금 더 자세히 말해 주세요.')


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
            try:
                asked = max(0, int(body.get('asked', 0)))
            except (TypeError, ValueError):
                asked = 0
            result, cost = answer(message, data, body.get('slots'), clean_history(body.get('history')), asked)
            result['seconds'] = round(time.time() - t0, 1)
            print(f'[agent] {result["type"]} {result["seconds"]}s ${cost} · {message[:60]}', flush=True)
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
