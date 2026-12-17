// 대화 화면(#chat)의 AI Agent: 오늘 달릴 편도 코스와 저녁 일정
// 테스트 서버(python ai-server/server.py, http://localhost:8787)로 열었을 때만 실제 AI와 대화해요.
// 다른 곳(GitHub Pages, 8765 미리보기)에서는 지금까지처럼 시안 대화를 보여 줘요.
//
// 과제 두 가지: run(오늘 달릴 코스와 저녁), checkout(체크아웃 날 짐·샤워·공항 계획)
// checkout의 시간표·코스·비용은 AI가 아니라 체크아웃 화면과 같은 코드(js/trip.js makePlan)가 계산해요.
//
// 흐름: 여행자가 말하면 → 꼭 필요한 조건(동네·거리·언제)이 비었으면 AI가 되묻고(최대 2번, 버튼으로 고를 수 있어요)
//       → 조건이 다 모이면 코스와 저녁을 골라요. 바람 방향·시간·걷는 시간은 서버가 데이터로 다시 계산해요.

import { makePlan, planHtml as tripPlanHtml, noPlanHtml } from './trip.js';
import { windFromDeg, DEFAULT_RULES } from './routes.js';

const AGENT_PORT = '8787';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => n.toLocaleString('ko-KR') + '원';
const nameOf = (name, L) => L === 'ko' || !name[L] ? name.ko : `${name[L]} (${name.ko})`;

const chat = $('chat');

// 대화 상태: 지금까지 대화, 알아낸 조건, 되물은 횟수
const state = { history: [], slots: {}, asked: 0, lang: 'ko' };
let AREAS = [];
let DATA = null; // 체크아웃 계획에 쓰는 stations, courses, trip, weather, rules
const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const KINDS = ['시장', '해산물', '고기·국수', '카페·디저트', '가볍게'];

// ── 되묻기 버튼 문구 (여행자 언어) ─────────────────────────
const T = {
  ko: {
    area: '어느 동네', km: '얼마나', time: '언제', dinner: '달린 뒤 저녁', party: '몇 명',
    flight: '비행기 출발 (다른 시각은 직접 적어 주세요)', flightType: '노선', checkout: '체크아웃', shoes: '러닝화',
    typeOpt: { domestic: '국내선', international: '국제선' }, shoesOpt: { false: '챙겨 왔어요', true: '빌릴래요' },
    kmOpt: { 2.5: '짧게 2.5km', 4: '보통 4km', 8: '길게 8km' }, timeOpt: { day: '낮에', night: '해 진 뒤' },
    noDinner: '저녁은 괜찮아요', partyOpt: { 1: '혼자', 2: '둘', 3: '셋 이상' },
    kind: { '시장': '시장', '해산물': '해산물', '고기·국수': '고기·국수', '카페·디저트': '카페·디저트', '가볍게': '가볍게' },
    send: '이대로 짜 주세요', any: '알아서 짜 주세요', anyMsg: '나머지는 알아서 짜 주세요',
    hello: '안녕하세요! 오늘 어디서, 얼마나 달리고 싶은지 편하게 말해 주세요. 떠나는 날 비행기 타기 전에 달리고 싶다면 그것도 짜 드려요. 빠진 조건은 제가 여쭤볼게요. 어느 언어로 말해도 돼요.'
  },
  en: {
    area: 'Where', km: 'How far', time: 'When', dinner: 'Dinner after', party: 'How many',
    flight: 'Flight time (or type another time)', flightType: 'Flight type', checkout: 'Check-out', shoes: 'Running shoes',
    typeOpt: { domestic: 'Domestic', international: 'International' }, shoesOpt: { false: 'I have mine', true: 'Rent a pair' },
    kmOpt: { 2.5: 'Short 2.5km', 4: 'Easy 4km', 8: 'Long 8km' }, timeOpt: { day: 'Daytime', night: 'After sunset' },
    noDinner: 'No dinner', partyOpt: { 1: 'Just me', 2: 'Two', 3: 'Three or more' },
    kind: { '시장': 'Market', '해산물': 'Seafood', '고기·국수': 'Meat & noodles', '카페·디저트': 'Cafe & dessert', '가볍게': 'Light bite' },
    send: 'Plan it like this', any: 'You choose', anyMsg: 'You choose the rest',
  },
  zh: {
    area: '哪一區', km: '跑多遠', time: '什麼時候', dinner: '跑完晚餐', party: '幾個人',
    flight: '班機起飛（其他時間請直接輸入）', flightType: '航線', checkout: '退房', shoes: '跑鞋',
    typeOpt: { domestic: '國內線', international: '國際線' }, shoesOpt: { false: '自己有帶', true: '要租' },
    kmOpt: { 2.5: '短 2.5km', 4: '一般 4km', 8: '長 8km' }, timeOpt: { day: '白天', night: '日落後' },
    noDinner: '不用晚餐', partyOpt: { 1: '一個人', 2: '兩個人', 3: '三人以上' },
    kind: { '시장': '市場', '해산물': '海鮮', '고기·국수': '肉與麵', '카페·디저트': '咖啡甜點', '가볍게': '輕食' },
    send: '就這樣排', any: '幫我決定', anyMsg: '其他幫我決定',
  }
};
const tr = L => T[L] || T.ko;

function options(key, L) {
  const t = tr(L);
  if (key === 'area') return AREAS.map(a => [a.id, a.name[L] || a.name.ko]);
  if (key === 'km') return [2.5, 4, 8].map(k => [k, t.kmOpt[k]]);
  if (key === 'time') return ['day', 'night'].map(k => [k, t.timeOpt[k]]);
  if (key === 'dinner') return [...KINDS.map(k => [k, t.kind[k]]), ['none', t.noDinner]];
  if (key === 'party') return [1, 2, 3].map(k => [k, t.partyOpt[k]]);
  if (key === 'flight') return ['14:00', '16:00', '18:00', '19:00', '21:00'].map(k => [k, k]);
  if (key === 'checkout') return ['10:00', '11:00', '12:00'].map(k => [k, k]);
  if (key === 'flightType') return ['domestic', 'international'].map(k => [k, t.typeOpt[k]]);
  if (key === 'shoes') return [false, true].map(k => [k, t.shoesOpt[k]]);
  return [];
}

// 버튼으로 고른 값을 조건에 넣어요
function applyPick(key, v) {
  const s = state.slots;
  if (key === 'km' || key === 'party') s[key] = Number(v);
  else if (key === 'shoes') s.shoes = v === 'true';
  else if (key === 'dinner') {
    if (v === 'none') { s.dinner = 'none'; delete s.kinds; }
    else { s.dinner = 'want'; s.kinds = [v]; }
  } else s[key] = v;
}

// 화면에 보여 줄 조건 요약 (한국어 화면)
function slotSummary(slots, assumed = []) {
  const a = AREAS.find(x => x.id === slots.area);
  const mark = k => assumed.includes(k) ? '<em>(기본값)</em>' : '';
  const parts = [];
  if (slots.task === 'checkout') {
    if (slots.area) parts.push(`🏨 ${esc(a ? a.name.ko : slots.area)} 숙소${mark('area')}`);
    if (slots.checkout) parts.push(`🧳 ${esc(slots.checkout)} 체크아웃${mark('checkout')}`);
    if (slots.flight) parts.push(`✈️ ${esc(slots.flight)} ${slots.flightType ? T.ko.typeOpt[slots.flightType] : ''}`);
    if (slots.km) parts.push(`🏃 ${esc(T.ko.kmOpt[slots.km])}${mark('km')}`);
    if (slots.shoes !== undefined) parts.push(`👟 ${T.ko.shoesOpt[slots.shoes]}${mark('shoes')}`);
    if (slots.rain) parts.push('☔ 비');
    return parts.length ? `<p class="ag-slots" aria-label="알아들은 조건">${parts.join('<span>·</span>')}</p>` : '';
  }
  if (slots.area) parts.push(`📍 ${esc(a ? a.name.ko : slots.area)}${mark('area')}`);
  if (slots.km) parts.push(`🏃 ${esc(T.ko.kmOpt[slots.km])}${mark('km')}`);
  if (slots.time) parts.push(`${slots.time === 'night' ? '🌙' : '☀️'} ${T.ko.timeOpt[slots.time]}${mark('time')}`);
  if (slots.dinner === 'want') parts.push(`🍽️ 저녁${slots.kinds?.length ? ' · ' + esc(slots.kinds.join(', ')) : ''}`);
  else if (slots.dinner === 'none') parts.push('🍽️ 저녁 없이');
  if (slots.party && slots.dinner === 'want') parts.push(`👥 ${slots.party >= 3 ? slots.party + '명' : T.ko.partyOpt[slots.party]}`);
  if (slots.rain) parts.push('☔ 비');
  return parts.length ? `<p class="ag-slots" aria-label="알아들은 조건">${parts.join('<span>·</span>')}</p>` : '';
}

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

// ── 되묻기 ───────────────────────────────────────────────
function askHtml(a) {
  const L = a.lang || 'ko', t = tr(L);
  const groups = (a.ask || []).map(key => `
    <div class="ag-ask" data-key="${key}" role="group" aria-label="${esc(t[key])}">
      <b>${esc(t[key])}</b>
      <div class="ag-chips">${options(key, L).map(([v, label]) =>
        `<button type="button" class="ag-chip" data-v="${esc(v)}" aria-pressed="false">${esc(label)}</button>`).join('')}</div>
    </div>`).join('');
  return `${slotSummary(a.slots)}<p class="ag-reply">${esc(a.reply)}</p>
    ${groups ? `${groups}<div class="ag-ask-go">
      <button type="button" class="btn ag-send" disabled>${esc(t.send)}</button>
      <button type="button" class="btn ghost ag-any">${esc(t.any)}</button></div>` : ''}`;
}

function wireAsk(el, a) {
  const L = a.lang || 'ko';
  const picks = {};
  const sendBtn = el.querySelector('.ag-send');
  el.querySelectorAll('.ag-ask').forEach(g => {
    g.addEventListener('click', e => {
      const b = e.target.closest('.ag-chip'); if (!b || b.disabled) return;
      g.querySelectorAll('.ag-chip').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      picks[g.dataset.key] = { v: b.dataset.v, label: b.textContent };
      if (sendBtn) sendBtn.disabled = false;
    });
  });
  const lock = () => el.querySelectorAll('button').forEach(b => { b.disabled = true; });
  sendBtn?.addEventListener('click', () => {
    const keys = Object.keys(picks); if (!keys.length) return;
    keys.forEach(k => applyPick(k, picks[k].v));
    lock();
    say(keys.map(k => picks[k].label).join(' · '));
  });
  el.querySelector('.ag-any')?.addEventListener('click', () => {
    Object.keys(picks).forEach(k => applyPick(k, picks[k].v));
    lock();
    say([...Object.values(picks).map(p => p.label), tr(L).anyMsg].join(' · '));
  });
}

// ── 코스와 저녁 ─────────────────────────────────────────
function planHtml(a) {
  const L = a.lang || 'ko';
  const c = a.course;
  const parts = [slotSummary(a.slots, a.assumed), `<p class="ag-reply">${esc(a.reply)}</p>`];
  if (c) parts.push(`
    <div class="ag-card">
      <p class="label">편도 코스 · ${c.km}km · 약 ${c.minutes}분 · 오르막 ${c.upM}m · 화장실 ${c.toilets}곳</p>
      <strong>${c.from.icon} ${esc(nameOf(c.from.name, L))} → ${c.to.icon} ${esc(nameOf(c.to.name, L))}</strong>
      <small>가는 길: ${esc(c.via.ko)} · 짐 맡기기 ${esc(c.from.hours)} · 도착 샤워 ${c.to.showers}칸 (${esc(c.to.hours)})</small>
      ${a.weather ? `<small>오늘 바람(예시): ${esc(a.weather.windDir)} ${a.weather.windMs}m/s · 비 올 확률 ${a.weather.rainChance}%</small>` : ''}
      ${whyList(c.reasons)}
    </div>`);
  if (a.dinner?.length) parts.push(`
    <div class="ag-card">
      <p class="label">달린 뒤 저녁 · 샤워 25분 뒤 출발</p>
      ${a.dinner.map((d, i) => `
        <strong>${i + 1}. ${d.icon} ${esc(nameOf(d.name, L))}</strong>
        <small>${esc(d.kind)} · ${i ? '앞 가게에서' : '도착 스테이션에서'} 걸어서 ${d.walkMin}분 · ${esc(d.hours)} · 1인 약 ${won(d.won)} · ${esc(nameOf(d.menu, L))}</small>
        ${whyList(d.reasons)}`).join('')}
    </div>`);
  if (a.guide) parts.push(`<div class="rt-guide" lang="${L === 'zh' ? 'zh-Hant' : L}"><b>${{ ko: '한국어 안내', en: 'English guide', zh: '中文說明' }[L] || '안내'}</b><p>${esc(a.guide)}</p></div>`);
  if (a.notes?.length) parts.push(`<p class="backup">${a.notes.map(esc).join('<br>')}</p>`);
  parts.push(`<div class="mini">
    ${c ? '<button class="btn" data-go="ticketBuy" style="padding:11px;margin-top:4px">이 코스로 런 패스 예약 (확인 화면으로)</button>' : ''}
    ${c ? '<button class="btn ghost" data-go="routes" style="padding:11px;margin-top:6px">편도 코스 화면에서 더 보기</button>' : ''}
    ${c ? `<button class="btn ghost" data-dinner="${esc(c.to.id)}" data-rain="${a.weather?.rain ? 'true' : 'false'}" style="padding:11px;margin-top:6px">도착 스테이션 근처 저녁 일정 다시 짜기</button>` : ''}
  </div>
  <p class="ag-meta">테스트 서버의 AI가 data/ 안에서만 골랐어요 · 시간·걷는 시간·바람 방향은 서버가 다시 계산했어요 · 스테이션과 가게는 시안용 예시예요 · ${a.seconds}초</p>`);
  return parts.join('');
}

// ── 체크아웃 날 계획 ────────────────────────────────────
// AI가 모은 조건으로, 체크아웃 화면과 같은 makePlan이 시간표를 계산해요.
function checkoutHtml(a) {
  const s = a.slots;
  const parts = [slotSummary(s, a.assumed), `<p class="ag-reply">${esc(a.reply)}</p>`];
  if (!DATA) {
    parts.push('<p class="backup">시간표에 필요한 데이터를 불러오지 못했어요. 체크아웃 날 계획 화면에서 다시 해 주세요.</p>');
  } else {
    const { stations, courses, trip, weather, rules } = DATA;
    const ask = {
      area: s.area, checkout: toMin(s.checkout), flight: toMin(s.flight), flightType: s.flightType, km: s.km, shoes: !!s.shoes,
      windFrom: weather ? windFromDeg(weather.windDir) : 270, windMs: weather ? weather.windMs : 5,
      rain: !!a.weather?.rain, rules
    };
    const p = makePlan(stations, courses, trip, ask);
    parts.push(`<div class="ag-trip">${p ? tripPlanHtml(p, ask, trip, AREAS, rules) : noPlanHtml(ask)}</div>`);
  }
  if (a.notes?.length) parts.push(`<p class="backup">${a.notes.map(esc).join('<br>')}</p>`);
  parts.push(`<p class="ag-meta">AI는 조건만 모았어요 · 시간표·코스·비용은 체크아웃 날 계획 화면과 같은 계산으로 data/에서 만들었어요 · 스테이션과 요금은 시안용 예시예요 · ${a.seconds}초</p>`);
  return parts.join('');
}

// ── 주고받기 ─────────────────────────────────────────────
function meBubble(text) {
  const me = document.createElement('div'); me.className = 'bubble me'; me.textContent = text;
  chat.appendChild(me);
  me.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

function say(text) { meBubble(text); return askAgent(text); }

async function askAgent(text) {
  const input = $('chatInput'), sendBtn = $('chatSend');
  input.disabled = sendBtn.disabled = true;
  const wait = bubble('ai ag-loading', `<span class="ag-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <span>조건을 살피고 바람과 코스, 가게 데이터를 보는 중이에요 · <b class="ag-sec">0</b>초</span>`);
  wait.setAttribute('role', 'status');
  const t0 = Date.now();
  const tick = setInterval(() => { wait.querySelector('.ag-sec').textContent = Math.round((Date.now() - t0) / 1000); }, 1000);
  try {
    const res = await fetch('/api/agent', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history: state.history, slots: state.slots, asked: state.asked })
    });
    const a = await res.json();
    wait.remove();
    if (!res.ok) { bubble('ai', `<p class="ag-reply">${esc(a.error || 'AI 답을 받지 못했어요.')}</p>`); return; }
    state.history.push({ role: 'user', text });
    state.history.push({ role: 'ai', text: a.reply });
    state.slots = a.slots || state.slots;
    state.lang = a.lang || state.lang;
    if (a.type === 'ask') {
      if (a.counted) state.asked += 1;
      wireAsk(bubble('ai ag-answer', askHtml(a)), a);
    } else {
      state.asked = 0; // 조건이 다 모였으니, 다음 말(예: "비 온대, 바꿔 줘")은 새로 고치는 요청이에요
      bubble('ai ag-answer', a.task === 'checkout' ? checkoutHtml(a) : planHtml(a));
    }
  } catch {
    wait.remove();
    bubble('ai', '<p class="ag-reply">테스트 서버에 닿지 못했어요. 서버 창이 켜져 있는지 확인해 주세요.</p>');
  } finally {
    clearInterval(tick);
    input.disabled = sendBtn.disabled = false;
    input.focus();
  }
}

function startOver() {
  Object.assign(state, { history: [], slots: {}, asked: 0, lang: 'ko' });
  chat.querySelectorAll('.bubble, .note').forEach(el => el.remove());
  bubble('ai', esc(T.ko.hello));
  $('chatInput').placeholder = '예: 탑동 숙소예요. 오늘 밤 가볍게 달리고 시장에서 저녁 먹고 싶어요';
}

// 테스트 서버로 열었을 때만 연결해요 (다른 곳에서는 /api 요청을 보내지 않아요)
if (location.port === AGENT_PORT) {
  fetch('/api/health').then(r => r.ok && r.json()).then(async h => {
    if (!h?.ok) return;
    const get = url => fetch(url).then(r => r.json());
    try {
      const [st, co, trip, weather, rules] = await Promise.all([get('data/stations.json'), get('data/courses.json'), get('data/trip.json'),
        get('data/weather.json').catch(() => null), get('data/weather_rules.json').catch(() => DEFAULT_RULES)]);
      AREAS = st.areas;
      DATA = { stations: st.stations, courses: co.courses, trip, weather, rules };
    } catch { AREAS = AREAS || []; }
    window.askAgent = askAgent; // index.html의 대화 send()가 이 함수를 불러요
    const note = document.createElement('p');
    note.className = 'ag-on';
    note.innerHTML = '🧪 AI 테스트 서버에 연결됐어요. 오늘 달릴 코스·저녁도, 체크아웃 날 짐·샤워·공항 계획도 대화로 짜요. 빠진 조건은 AI가 되물어요. <button type="button" class="ag-reset">처음부터 다시</button>';
    note.querySelector('.ag-reset').addEventListener('click', startOver);
    chat.prepend(note);
    startOver(); // 시안 대화는 지우고 새 대화로 시작해요
  }).catch(() => {});
}
