// 대화 화면(#chat)의 AI 추천 자리
// 테스트 서버(python ai-server/server.py, http://localhost:8787)로 열었을 때만 실제 AI에게 물어봐요.
// 다른 곳(GitHub Pages, 8765 미리보기)에서는 지금까지처럼 시안 답을 보여 줘요.

const AGENT_PORT = '8787';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => n.toLocaleString('ko-KR') + '원';
const nameOf = (name, L) => L === 'ko' || !name[L] ? name.ko : `${name[L]} (${name.ko})`;

const chat = $('chat');

function bubble(cls, html) {
  const el = document.createElement('div');
  el.className = 'bubble ' + cls;
  el.innerHTML = html;
  chat.appendChild(el);
  el.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return el;
}

const whyList = list => list?.length
  ? `<ul class="rt-why">${list.map(x => `<li class="${x.ok === false ? 'warn' : 'ok'}">${esc(x.t)}</li>`).join('')}</ul>` : '';

function answerHtml(a) {
  const L = a.lang || 'ko';
  const c = a.course;
  const parts = [`<p class="ag-reply">${esc(a.reply)}</p>`];
  if (c) parts.push(`
    <div class="ag-card">
      <p class="label">편도 코스 · ${c.km}km${c.minutes ? ` · 약 ${c.minutes}분` : ''} · 오르막 ${c.upM}m · 화장실 ${c.toilets}곳</p>
      <strong>${c.from.icon} ${esc(c.from.name.ko)} → ${c.to.icon} ${esc(c.to.name.ko)}</strong>
      <small>가는 길: ${esc(c.via.ko)}</small>
      ${whyList(c.reasons)}
    </div>`);
  if (a.dinner?.length) parts.push(`
    <div class="ag-card">
      <p class="label">달린 뒤 저녁</p>
      ${a.dinner.map((d, i) => `
        <strong>${i + 1}. ${d.icon} ${esc(nameOf(d.name, L))}</strong>
        <small>${esc(d.kind)}${d.walkMin ? ` · 걸어서 ${d.walkMin}분` : ''} · ${esc(d.hours)} · 1인 약 ${won(d.won)} · ${esc(nameOf(d.menu, L))}</small>
        ${whyList(d.reasons)}`).join('')}
    </div>`);
  if (a.guide) parts.push(`<div class="rt-guide" lang="${L === 'zh' ? 'zh-Hant' : L}"><b>${{ ko: '한국어 안내', en: 'English guide', zh: '中文說明' }[L] || '안내'}</b><p>${esc(a.guide)}</p></div>`);
  if (a.notes?.length) parts.push(`<p class="backup">${a.notes.map(esc).join('<br>')}</p>`);
  parts.push(`<div class="mini">
    ${c ? '<button class="btn" data-go="routes" style="padding:11px;margin-top:4px">편도 코스 화면에서 더 보기</button>' : ''}
    ${c ? `<button class="btn ghost" data-dinner="${esc(c.to.id)}" style="padding:11px;margin-top:6px">도착 스테이션 근처 저녁 일정 다시 짜기</button>` : ''}
  </div>
  <p class="ag-meta">테스트 서버의 AI가 data/ 안에서만 골랐어요 · ${a.seconds}초</p>`);
  return parts.join('');
}

async function askAgent(text) {
  const input = $('chatInput'), sendBtn = $('chatSend');
  input.disabled = sendBtn.disabled = true;
  const wait = bubble('ai ag-loading', `<span class="ag-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <span>바람과 코스, 가게 데이터를 보고 고르는 중이에요 · <b class="ag-sec">0</b>초</span>`);
  wait.setAttribute('role', 'status');
  const t0 = Date.now();
  const tick = setInterval(() => { wait.querySelector('.ag-sec').textContent = Math.round((Date.now() - t0) / 1000); }, 1000);
  try {
    const res = await fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) });
    const a = await res.json();
    wait.remove();
    if (!res.ok) bubble('ai', `<p class="ag-reply">${esc(a.error || 'AI 답을 받지 못했어요.')}</p>`);
    else bubble('ai ag-answer', answerHtml(a));
  } catch {
    wait.remove();
    bubble('ai', '<p class="ag-reply">테스트 서버에 닿지 못했어요. 서버 창이 켜져 있는지 확인해 주세요.</p>');
  } finally {
    clearInterval(tick);
    input.disabled = sendBtn.disabled = false;
    input.focus();
  }
}

// 테스트 서버로 열었을 때만 연결해요 (다른 곳에서는 /api 요청을 보내지 않아요)
if (location.port === AGENT_PORT) {
  fetch('/api/health').then(r => r.ok && r.json()).then(h => {
    if (!h?.ok) return;
    window.askAgent = askAgent; // index.html의 대화 send()가 이 함수를 불러요
    const note = document.createElement('p');
    note.className = 'ag-on';
    note.textContent = '🧪 AI 테스트 서버에 연결됐어요. 여행 조건을 한 줄로 보내면 AI가 데이터 안에서 코스와 저녁을 골라 답해요.';
    chat.prepend(note);
  }).catch(() => {});
}
