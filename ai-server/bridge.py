"""런스테이션 제주 · 테스트 서버와 하위 에이전트를 잇는 쪽지함

python ai-server/server.py --subagent 로 서버를 열면, 대화창의 말이 쪽지(파일)로 ai-server/.queue/ 에 놓여요.
Claude Code에서 띄운 하위 에이전트 하나가 아래 명령으로 쪽지를 받아 AI 역할로 답해요.

    python ai-server/bridge.py data              data/ 내용을 한 번 읽어요
    python ai-server/bridge.py next              다음 말이 올 때까지 기다려요 (최대 9분)
    python ai-server/bridge.py next --reply ID   표준 입력의 JSON으로 답하고, 이어서 다음 말을 기다려요

내 컴퓨터 안에서 파일로만 오가서, 다른 사이트나 컴퓨터에서는 쪽지함에 닿지 못해요.
"""
import os
import sys
import time
import uuid
from pathlib import Path

from agent_core import data_text, load_data, parse_json

BOX = Path(__file__).resolve().parent / '.queue'
ALIVE = BOX / 'alive'      # 하위 에이전트가 기다리는 동안 계속 고쳐 써요
WAIT_REPLY = 85            # 초. 화면은 90초까지 기다려요
WAIT_NEXT = 540            # 초. 하위 에이전트의 명령 하나는 10분까지만 돌 수 있어요
FRESH = 60                 # 초. 이 안에 소식이 있었으면 하위 에이전트가 있는 것으로 봐요


def put(path, text):
    """반쯤 쓴 파일을 읽지 않도록, 다 쓴 다음 이름을 바꿔요."""
    tmp = path.with_suffix('.tmp')
    tmp.write_text(text, encoding='utf-8')
    os.replace(tmp, path)


def reset():
    BOX.mkdir(exist_ok=True)
    for f in BOX.iterdir():
        f.unlink(missing_ok=True)


def agent_ready():
    try:
        return time.time() - ALIVE.stat().st_mtime < FRESH or any(BOX.glob('*.taken'))
    except FileNotFoundError:
        return False


# ── 서버 쪽 ─────────────────────────────────────────────
def ask_waiting_agent(_data, turn):
    """쪽지를 놓고 하위 에이전트의 답을 기다려요."""
    if not agent_ready():
        raise RuntimeError('기다리는 하위 에이전트가 없어요')
    rid = f'{time.time_ns()}-{uuid.uuid4().hex[:6]}'
    req, taken, res = (BOX / f'{rid}.{x}' for x in ('req', 'taken', 'res'))
    put(req, turn)
    try:
        end = time.time() + WAIT_REPLY
        while time.time() < end:
            if res.exists():
                return parse_json(res.read_text(encoding='utf-8')), None
            time.sleep(0.1)
        raise TimeoutError(f'하위 에이전트가 {WAIT_REPLY}초 안에 답하지 못했어요')
    finally:
        for f in (req, taken, res):
            f.unlink(missing_ok=True)


# ── 하위 에이전트 쪽 ───────────────────────────────────────
def reply(rid):
    text = sys.stdin.buffer.read().decode('utf-8')
    if not rid.replace('-', '').isalnum():
        sys.exit('ID가 이상해요')
    try:
        parse_json(text)
    except ValueError as e:
        sys.exit(f'JSON이 아니에요({e}). 고쳐서 같은 ID로 다시 보내세요.')
    if not (BOX / f'{rid}.taken').exists():
        print('(이 말은 이미 시간이 지나 답을 전하지 못했어요)')
        return
    put(BOX / f'{rid}.res', text)


def wait_next():
    BOX.mkdir(exist_ok=True)
    end = time.time() + WAIT_NEXT
    beat = 0
    while time.time() < end:
        if time.time() - beat > 2:
            ALIVE.write_text('', encoding='utf-8')
            beat = time.time()
        for req in sorted(BOX.glob('*.req')):
            taken = req.with_suffix('.taken')
            try:
                os.replace(req, taken)
                turn = taken.read_text(encoding='utf-8')
            except FileNotFoundError:
                continue  # 그사이 시간이 지나 치워진 말
            print(f'ID: {req.stem}\n{turn}')
            return
        time.sleep(0.1)
    print('NONE')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    args = sys.argv[1:]
    if args == ['data']:
        print(data_text(load_data()))
    elif args[:1] == ['next']:
        if args[1:2] == ['--reply'] and len(args) == 3:
            reply(args[2])
        wait_next()
    else:
        sys.exit(__doc__)
