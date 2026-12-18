// 대화 화면(#chat)의 AI Agent: 오늘 달릴 편도 코스와 저녁 일정
// 세 가지 방식으로 돌아가요. 답의 모양은 같아서 아래 그리기 코드를 같이 써요.
// - AI 테스트 서버(python ai-server/server.py, http://localhost:8787)로 열면: 내 컴퓨터의 claude 명령이 답해요.
// - 그 밖(GitHub Pages 등)에서는: Vercel 함수(api/agent.py)를 거쳐 Gemini API가 답해요.
//   API 키는 Vercel에만 있고 사이트 코드에는 없어요.
// - Vercel 함수에 닿지 못하면: AI 없이 브라우저가 말 속 단어로 알아들어요(js/agent-local.js).
//
// 과제 세 가지: run(오늘 달릴 코스와 저녁), checkout(체크아웃 날 짐·샤워·공항 계획), activity(날씨·동행에 맞춰 일정 바꾸기)
// checkout의 시간표·코스·비용은 AI가 아니라 체크아웃 화면과 같은 코드(js/trip.js makePlan)가 계산해요.
// activity의 활동 고르기·시간표·금액도 활동 화면과 같은 코드(js/activity.js plan, meetUp)가 계산해요.
//
// 흐름: 여행자가 말하면 → 꼭 필요한 조건(동네·거리·언제)이 비었으면 AI가 되묻고(최대 2번, 버튼으로 고를 수 있어요)
//       → 조건이 다 모이면 코스와 저녁을 골라요. 바람 방향·시간·걷는 시간은 서버가 데이터로 다시 계산해요.

import { makePlan, planHtml as tripPlanHtml, noPlanHtml } from './trip.js';
import { windFromDeg, DEFAULT_RULES } from './routes.js';
import { checkHtml } from './result-kit.js';
import { favBtn } from './fav.js';
import { localAnswer, tidyAi, TASKS } from './agent-local.js';
import { checkoutAlts, activityAlts, dinnerAlts, noFood } from './agent-alt.js';
import { plan as activityPlan, meetUp, pickHtml, alertHtml, outListHtml, meetHtml } from './activity.js';

const AGENT_PORT = '8787';
const AGENT_API = 'https://oreum-my.vercel.app/api/agent'; // 공개 사이트용 AI (Vercel 함수)
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => n.toLocaleString('ko-KR') + '원';
const nameOf = (name, L) => L === 'ko' || !name[L] ? name.ko : `${name[L]} (${name.ko})`;

const chat = $('chat');

// 대화 상태: 지금까지 대화, 알아낸 조건, 되물은 횟수
const state = { history: [], slots: {}, asked: 0, lang: 'ko', lastAsk: [] };
// AI가 어디에 있는지: 'server'(AI 테스트 서버) 또는 'api'(Vercel 함수)
const AI = location.port === AGENT_PORT ? { kind: 'server', url: '/api/agent', health: '/api/health', wait: 90000 }
  : { kind: 'api', url: AGENT_API, health: AGENT_API, wait: 20000 };
// AI가 켜져 있으면 'server'나 'api', 꺼져 있으면 'local'(규칙 기반). 꺼져도 1분 뒤 다음 말에서 다시 확인해요
let MODE = 'local';
let nextCheck = 0;
const RECHECK = 60000;
let PLACES = [];
let AREAS = [];
let DATA = null; // 체크아웃 계획에 쓰는 stations, courses, trip, weather, rules
let ACT = null;  // 활동 바꾸기에 쓰는 데이터 (js/activity.js와 같은 모양)
const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const KINDS = ['시장', '해산물', '고기·국수', '카페·디저트', '가볍게'];

// ── 되묻기 버튼 문구 (여행자 언어) ─────────────────────────
const T = {
  ko: {
    area: '어느 동네', km: '얼마나', time: '언제', dinner: '달린 뒤 저녁', party: '몇 명',
    flight: '비행기 출발', exact: '다른 시각', edit: '조건 바꾸기', menu: '다른 계획 짜기', editAsk: '바꿀 조건만 골라 주세요. 나머지는 그대로 둘게요.', menuAsk: '무엇을 짜 드릴까요?', flightType: '노선', checkout: '체크아웃', shoes: '러닝화',
    typeOpt: { domestic: '국내선', international: '국제선' }, shoesOpt: { false: '챙겨 왔어요', true: '빌릴래요' },
    who: '누구와', kid: '아이 나이', stroller: '유모차', wants: '하고 싶은 것 (여러 개 골라도 돼요)', start: '나설 때', hours: '쓸 시간',
    whoOpt: { solo: '혼자', pair: '커플·친구', family: '아이와 가족' }, kidOpt: { '0-3': '0~3살', '4-7': '4~7살', '8-12': '8~12살' },
    strollerOpt: { true: '끌고 가요', false: '없어요' }, wantOpt: { run: '🏃 달리기', walk: '🚶 걷기·오름', sea: '🏖️ 바다 물놀이' },
    startOpt: { 10: '오전 10시', 14: '오후 2시', 16: '오후 4시' }, hoursOpt: { 1.5: '1시간 반', 2: '2시간', 3: '3시간', 4: '반나절' },
    kmOpt: { 2.5: '짧게 2.5km', 4: '보통 4km', 8: '길게 8km' }, timeOpt: { day: '낮에', night: '해 진 뒤' },
    noDinner: '저녁은 괜찮아요', partyOpt: { 1: '혼자', 2: '둘', 3: '셋 이상' },
    kind: { '시장': '시장', '해산물': '해산물', '고기·국수': '고기·국수', '카페·디저트': '카페·디저트', '가볍게': '가볍게' },
    send: '이대로 짜 주세요', any: '알아서 짜 주세요', anyMsg: '나머지는 알아서 짜 주세요',
    hello: '안녕하세요! 바람을 등지고 빈손으로 달리는 하루를 같이 짜 드릴게요. 무엇부터 할까요? 아래에서 고르거나 편하게 말해 주세요. 빠진 조건은 제가 여쭤볼게요.'
  },
  en: {
    area: 'Where', km: 'How far', time: 'When', dinner: 'Dinner after', party: 'How many',
    flight: 'Flight time', exact: 'Other time', edit: 'Change details', menu: 'Plan something else', editAsk: 'Pick only what you want to change. I will keep the rest.', menuAsk: 'What shall I plan?', flightType: 'Flight type', checkout: 'Check-out', shoes: 'Running shoes',
    typeOpt: { domestic: 'Domestic', international: 'International' }, shoesOpt: { false: 'I have mine', true: 'Rent a pair' },
    who: 'With whom', kid: "Child's age", stroller: 'Stroller', wants: 'What you want to do (pick any)', start: 'Start', hours: 'Time you have',
    whoOpt: { solo: 'Just me', pair: 'Couple / friends', family: 'Family with kids' }, kidOpt: { '0-3': '0-3 yrs', '4-7': '4-7 yrs', '8-12': '8-12 yrs' },
    strollerOpt: { true: 'Bringing one', false: 'No stroller' }, wantOpt: { run: '🏃 Run', walk: '🚶 Walk / oreum', sea: '🏖️ Beach & water' },
    startOpt: { 10: '10 am', 14: '2 pm', 16: '4 pm' }, hoursOpt: { 1.5: '1.5 hours', 2: '2 hours', 3: '3 hours', 4: 'Half a day' },
    kmOpt: { 2.5: 'Short 2.5km', 4: 'Easy 4km', 8: 'Long 8km' }, timeOpt: { day: 'Daytime', night: 'After sunset' },
    noDinner: 'No dinner', partyOpt: { 1: 'Just me', 2: 'Two', 3: 'Three or more' },
    kind: { '시장': 'Market', '해산물': 'Seafood', '고기·국수': 'Meat & noodles', '카페·디저트': 'Cafe & dessert', '가볍게': 'Light bite' },
    send: 'Plan it like this', any: 'You choose', anyMsg: 'You choose the rest',
  },
  zh: {
    area: '哪一區', km: '跑多遠', time: '什麼時候', dinner: '跑完晚餐', party: '幾個人',
    flight: '班機起飛', exact: '其他時間', edit: '更改條件', menu: '排其他計畫', editAsk: '只選要改的條件，其他會保留。', menuAsk: '要排什麼呢？', flightType: '航線', checkout: '退房', shoes: '跑鞋',
    typeOpt: { domestic: '國內線', international: '國際線' }, shoesOpt: { false: '自己有帶', true: '要租' },
    who: '和誰', kid: '孩子年齡', stroller: '嬰兒車', wants: '想做什麼（可複選）', start: '出發時間', hours: '可用時間',
    whoOpt: { solo: '一個人', pair: '情侶・朋友', family: '帶孩子的家庭' }, kidOpt: { '0-3': '0~3歲', '4-7': '4~7歲', '8-12': '8~12歲' },
    strollerOpt: { true: '有帶', false: '沒有' }, wantOpt: { run: '🏃 跑步', walk: '🚶 散步・登山丘', sea: '🏖️ 海邊玩水' },
    startOpt: { 10: '上午10點', 14: '下午2點', 16: '下午4點' }, hoursOpt: { 1.5: '1個半小時', 2: '2小時', 3: '3小時', 4: '半天' },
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
  if (key === 'flight') return (state.slots.flightChoices || ['14:00', '16:00', '18:00', '19:00', '21:00']).map(k => [k, k]);
  if (key === 'checkout') return ['10:00', '11:00', '12:00'].map(k => [k, k]);
  if (key === 'flightType') return ['domestic', 'international'].map(k => [k, t.typeOpt[k]]);
  if (key === 'shoes') return [false, true].map(k => [k, t.shoesOpt[k]]);
  if (key === 'who') return ['solo', 'pair', 'family'].map(k => [k, t.whoOpt[k]]);
  if (key === 'kid') return ['0-3', '4-7', '8-12'].map(k => [k, t.kidOpt[k]]);
  if (key === 'stroller') return [true, false].map(k => [k, t.strollerOpt[k]]);
  if (key === 'wants') return ['run', 'walk', 'sea'].map(k => [k, t.wantOpt[k]]);
  if (key === 'start') return [10, 14, 16].map(k => [k, t.startOpt[k]]);
  if (key === 'hours') return [1.5, 2, 3, 4].map(k => [k, t.hoursOpt[k]]);
  return [];
}

// 지금 조건에 이미 들어 있는 값인지 (조건 바꾸기에서 눌린 모양으로 보여 줘요)
function isSet(key, v) {
  const s = state.slots;
  if (key === 'dinner') return v === 'none' ? s.dinner === 'none' : s.dinner === 'want' && !!s.kinds?.includes(v);
  if (key === 'wants') return !!s.wants?.includes(v);
  if (key === 'party' && v === 3) return s.party >= 3;
  return s[key] === v;
}

// 고른 버튼을 한꺼번에 조건에 넣고, 바뀐 조건만 돌려줘요
function applyPicks(picks) {
  if (picks.who && picks.who.v !== state.slots.who) { delete state.slots.kid; delete state.slots.stroller; }
  Object.keys(picks).forEach(k => applyPick(k, picks[k].v));
  const keys = Object.keys(picks).flatMap(k => k === 'dinner' ? ['dinner', 'kinds'] : [k]);
  return Object.fromEntries(keys.filter(k => state.slots[k] !== undefined).map(k => [k, state.slots[k]]));
}

// 버튼으로 고른 값을 조건에 넣어요
function applyPick(key, v) {
  const s = state.slots;
  if (key === 'km' || key === 'party') s[key] = Number(v);
  else if (key === 'shoes' || key === 'stroller') s[key] = v === 'true';
  else if (key === 'start' || key === 'hours') s[key] = Number(v);
  else if (key === 'wants') s.wants = [].concat(v);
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
  const wind = { strong: '💨 센 바람', storm: '🌪️ 강풍' };
  if (slots.task === 'activity') {
    const k = T.ko;
    if (slots.area) parts.push(`📍 ${esc(a ? a.name.ko : slots.area)}${mark('area')}`);
    if (slots.who) parts.push(`👥 ${k.whoOpt[slots.who]}${slots.who === 'family' && slots.kid ? ` (${k.kidOpt[slots.kid]}${slots.stroller ? ' · 유모차' : ''})` : ''}${mark('who')}`);
    if (slots.wants?.length) parts.push(`${slots.wants.map(w => k.wantOpt[w]).join(', ')}${slots.split ? ' · 나눠 갔다 만나기' : ''}${mark('wants')}`);
    if (slots.sky && slots.sky !== 'today') parts.push({ rain: '☔ 비', strong: '💨 센 바람', storm: '🌪️ 강풍' }[slots.sky]);
    if (slots.start) parts.push(`🕑 ${Math.floor(slots.start)}시${slots.start % 1 ? ' 반' : ''}부터${mark('start')}`);
    if (slots.hours) parts.push(`⏳ ${k.hoursOpt[slots.hours]}${mark('hours')}`);
    return parts.length ? `<p class="ag-slots" aria-label="알아들은 조건">${parts.join('<span>·</span>')}</p>` : '';
  }
  if (slots.task === 'checkout') {
    if (slots.area) parts.push(`🏨 ${esc(a ? a.name.ko : slots.area)} 숙소${mark('area')}`);
    if (slots.checkout) parts.push(`🧳 ${esc(slots.checkout)} 체크아웃${mark('checkout')}`);
    if (slots.flight) parts.push(`✈️ ${esc(slots.flight)} ${slots.flightType ? T.ko.typeOpt[slots.flightType] : ''}`);
    if (slots.km) parts.push(`🏃 ${esc(T.ko.kmOpt[slots.km])}${mark('km')}`);
    if (slots.shoes !== undefined) parts.push(`👟 ${T.ko.shoesOpt[slots.shoes]}${mark('shoes')}`);
    if (wind[slots.sky]) parts.push(wind[slots.sky]);
    else if (slots.rain) parts.push('☔ 비');
    return parts.length ? `<p class="ag-slots" aria-label="알아들은 조건">${parts.join('<span>·</span>')}</p>` : '';
  }
  if (slots.area) parts.push(`📍 ${esc(a ? a.name.ko : slots.area)}${mark('area')}`);
  if (slots.km) parts.push(`🏃 ${esc(T.ko.kmOpt[slots.km])}${mark('km')}`);
  if (slots.time) parts.push(`${slots.time === 'night' ? '🌙' : '☀️'} ${T.ko.timeOpt[slots.time]}${mark('time')}`);
  if (slots.dinner === 'want') parts.push(`🍽️ 저녁${slots.kinds?.length ? ' · ' + esc(slots.kinds.join(', ')) : ''}`);
  else if (slots.dinner === 'none') parts.push(`🍽️ 저녁 없이${mark('dinner')}`);
  if (slots.party && slots.dinner === 'want') parts.push(`👥 ${slots.party >= 3 ? slots.party + '명' : T.ko.partyOpt[slots.party]}`);
  if (wind[slots.sky]) parts.push(wind[slots.sky]);
  else if (slots.rain) parts.push('☔ 비');
  return parts.length ? `<p class="ag-slots" aria-label="알아들은 조건">${parts.join('<span>·</span>')}</p>` : '';
}

function bubble(cls, html) {
  const el = document.createElement('div');
  el.className = 'bubble ' + cls;
  el.innerHTML = html;
  chat.appendChild(el);
  // 답은 첫 줄부터 읽도록 위쪽에 맞추고, 짧은 말은 아래로 이어 붙여요. 첫인사는 화면을 움직이지 않아요
  if (!cls.includes('ag-hello')) el.scrollIntoView({ behavior: 'smooth', block: cls.includes('ag-answer') ? 'start' : 'end' });
  return el;
}

// ── 첫인사: 세 과제 중 고르기 ─────────────────────────────
const MENU = [
  ['run', '🏃', '오늘 달릴 코스와 저녁', '바람 등지고 달린 뒤 맛집까지', '오늘 달릴 코스와 저녁을 짜 주세요'],
  ['checkout', '🧳', '떠나는 날 짐·샤워·공항', '비행기 시각에 맞춘 시간표', '체크아웃 날 계획을 짜 주세요'],
  ['activity', '🌦️', '날씨·동행에 맞춘 활동', '비 오는 날, 아이나 친구와', '날씨와 동행에 맞는 활동을 골라 주세요']
];
const menuHtml = () => `<div class="ag-menu">${MENU.map(([k, ic, t, s]) =>
  `<button type="button" data-task="${k}"><span aria-hidden="true">${ic}</span><b>${t}</b><small>${s}</small></button>`).join('')}</div>`;
// 과제를 고르면 바로 조건을 여쭤봐요. 첫 질문은 정해져 있어서 AI를 부르지 않아요
function startTask(k) {
  const m = MENU.find(x => x[0] === k); if (!m || busy) return;
  state.slots = { ...(state.slots.area ? { area: state.slots.area } : {}), task: k };
  state.asked = 0;
  say(m[4], { picked: true, opener: true });
}
chat.addEventListener('click', e => {
  const t = e.target.closest('[data-task]'); if (t) return startTask(t.dataset.task);
  const go = e.target.closest('[data-open]'); // 결과 뒤의 "조건 바꾸기", "다른 계획 짜기"
  if (go && !busy) return go.dataset.open === 'edit' ? openEdit() : openMenu();
  const b = e.target.closest('[data-alt]'); if (!b || busy) return;
  const alt = JSON.parse(b.dataset.alt);
  Object.assign(state.slots, alt.slots);
  say(alt.say, { picked: true, slots: alt.slots });
});
// 이 두 가지는 정해진 버튼이라 AI가 있든 없든 바로 보여 줘요
function openEdit() {
  const s = state.slots, t = tr(state.lang);
  const ask = TASKS[s.task || 'run'].ask.filter(k => !(k === 'party' && s.dinner !== 'want') && !((k === 'kid' || k === 'stroller') && s.who !== 'family'));
  state.lastAsk = ask;
  const a = { type: 'ask', task: s.task, lang: state.lang, reply: t.editAsk, ask, slots: s, edit: true };
  wireAsk(bubble('ai ag-answer', askHtml(a)), a);
}
function openMenu() { bubble('ai ag-answer', `<p class="ag-reply">${esc(tr(state.lang).menuAsk)}</p>${menuHtml()}`); }

// ── 결과 뒤: 가까운 대안과 이어서 할 말 ─────────────────────
const altBtn = x => `<button type="button" class="ag-chip" data-alt="${esc(JSON.stringify({ say: x.say, slots: x.slots || {} }))}">${esc(x.go)}</button>`;
function altsHtml(list, title = '가까운 대안') {
  if (!list.length) return '';
  return `<div class="ag-alt"><b>${esc(title)}</b><ul>${list.map(x => `<li>${esc(x.t)}${x.go ? altBtn(x) : ''}</li>`).join('')}</ul></div>`;
}
const MORE = {
  run: [['더 짧게', '더 짧게 달릴래요', { km: 2.5 }], ['비 온대요', '비 온대요, 바꿔 주세요', { rain: true }], ['저녁도 함께', '저녁도 같이 짜 주세요', { dinner: 'want' }]],
  checkout: [['더 짧게', '더 짧게 달릴래요', { km: 2.5 }], ['비 온대요', '비 온대요, 바꿔 주세요', { rain: true }], ['러닝화 빌리기', '러닝화도 빌릴래요', { shoes: true }]],
  activity: [['비 온대요', '비 온대요, 바꿔 주세요', { sky: 'rain', rain: true }], ['시간 늘리기', '쓸 시간을 4시간으로 늘려 주세요', { hours: 4 }], ['바다로', '바다 물놀이로 바꿔 주세요', { wants: ['sea'] }]]
};
// 이미 들어간 조건은 빼고, 이어서 바꿀 만한 것만 보여 줘요
function moreHtml(a) {
  const windy = ['strong', 'storm'].includes(a.slots.sky); // 센 바람에는 바다를 권하지 않고, 강풍 조건을 비로 덮어쓰지 않아요
  const same = ([k, v]) => JSON.stringify(a.slots[k]) === JSON.stringify(v);
  const list = (MORE[a.task] || MORE.run).filter(([, , s]) => !Object.entries(s).every(same) && !(windy && (s.wants || s.rain)));
  const t = tr(a.lang), open = (k, label) => `<button type="button" class="ag-chip" data-open="${k}">${esc(label)}</button>`;
  return `<div class="ag-more"><b>이어서 바꿔 볼까요?</b><div class="ag-chips">${list.map(([go, say, s]) => altBtn({ go, say, slots: s })).join('')}${open('edit', '⚙️ ' + t.edit)}${open('menu', '↩ ' + t.menu)}</div></div>`;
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
        `<button type="button" class="ag-chip" data-v="${esc(v)}" aria-pressed="${a.edit ? isSet(key, v) : key === 'area' && v === a.slots?.nearArea}">${esc(label)}</button>`).join('')}${key === 'flight'
        ? `<label class="ag-time">${esc(t.exact)} <input type="time" value="${a.edit ? esc(a.slots.flight || '') : ''}"></label>` : ''}</div>
    </div>`).join('');
  return `${slotSummary(a.slots)}<p class="ag-reply">${esc(a.reply)}</p>
    ${groups ? `${groups}<div class="ag-ask-go">
      <button type="button" class="btn ag-send" disabled>${esc(t.send)}</button>
      ${a.edit ? '' : `<button type="button" class="btn ghost ag-any">${esc(t.any)}</button>`}</div>` : ''}${a.menu || !groups ? menuHtml() : ''}`;
}

function wireAsk(el, a) {
  const L = a.lang || 'ko';
  const picks = {};
  const sendBtn = el.querySelector('.ag-send');
  const near = !a.edit && el.querySelector('[data-key="area"] .ag-chip[aria-pressed="true"]'); // 가까운 동네를 미리 골라 뒀으면
  if (near) { picks.area = { v: near.dataset.v, label: near.textContent }; sendBtn.disabled = false; }
  el.querySelectorAll('.ag-ask').forEach(g => {
    g.addEventListener('click', e => {
      const b = e.target.closest('.ag-chip'); if (!b || b.disabled) return;
      if (g.dataset.key === 'wants') { // 하고 싶은 것은 여러 개 골라요
        b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
        const on = [...g.querySelectorAll('.ag-chip[aria-pressed="true"]')];
        if (on.length) picks.wants = { v: on.map(x => x.dataset.v), label: on.map(x => x.textContent).join(', ') };
        else delete picks.wants;
        if (sendBtn) sendBtn.disabled = !Object.keys(picks).length;
        return;
      }
      g.querySelectorAll('.ag-chip').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      picks[g.dataset.key] = { v: b.dataset.v, label: b.textContent };
      if (sendBtn) sendBtn.disabled = false;
      const time = g.querySelector('.ag-time input'); if (time) time.value = b.dataset.v;
    });
    g.querySelector('.ag-time input')?.addEventListener('input', e => { // 비행기 시각을 분까지 정확하게
      const v = e.target.value;
      g.querySelectorAll('.ag-chip').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === v)));
      if (v) picks.flight = { v, label: v }; else delete picks.flight;
      if (sendBtn) sendBtn.disabled = !Object.keys(picks).length;
    });
  });
  const lock = () => el.querySelectorAll('button, input').forEach(b => { b.disabled = true; });
  sendBtn?.addEventListener('click', () => {
    const keys = Object.keys(picks); if (!keys.length || busy) return;
    const slots = applyPicks(picks);
    lock();
    say(keys.map(k => picks[k].label).join(' · '), { picked: true, slots });
  });
  el.querySelector('.ag-any')?.addEventListener('click', () => {
    if (busy) return;
    const slots = applyPicks(picks);
    lock();
    say([...Object.values(picks).map(p => p.label), tr(L).anyMsg].join(' · '), { picked: true, slots });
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
      ${a.weather ? `<small>${a.weather.said ? '말씀하신 바람으로 계산' : '오늘 바람(예시)'}: ${esc(a.weather.windDir)} ${a.weather.windMs}m/s · 비 올 확률 ${a.weather.rainChance}%</small>` : ''}
      ${whyList(c.reasons)}
      ${favBtn('course', c.courseId, '이 코스')}
      ${checkHtml(c.check)}
    </div>`);
  if (a.dinner?.length) parts.push(`
    <div class="ag-card">
      <p class="label">달린 뒤 저녁 · 샤워 25분 뒤 출발</p>
      ${a.dinner.map((d, i) => `
        <strong>${i + 1}. ${d.icon} ${esc(nameOf(d.name, L))}</strong>
        <small>${esc(d.kind)} · ${i ? '앞 가게에서' : '도착 스테이션에서'} 걸어서 ${d.walkMin}분 · ${esc(d.hours)} · 1인 약 ${won(d.won)} · ${esc(nameOf(d.menu, L))}</small>
        ${whyList(d.reasons)}${checkHtml(d.check)}${favBtn('place', d.id, d.name.ko)}`).join('')}
    </div>`);
  if (!c) parts.push(altsHtml([{ t: '지붕 아래에서 할 수 있는 활동을 찾아볼 수 있어요.', go: '날씨에 맞는 활동 찾기', say: '날씨와 동행에 맞는 활동을 골라 주세요', slots: { task: 'activity' } }]));
  else if (DATA) parts.push(altsHtml(dinnerAlts(a, { stations: DATA.stations, places: PLACES }), '원하신 종류를 못 넣은 까닭'));
  if (a.guide) parts.push(`<div class="rt-guide" lang="${L === 'zh' ? 'zh-Hant' : L}"><b>${{ ko: '한국어 안내', en: 'English guide', zh: '中文說明' }[L] || '안내'}</b><p>${esc(a.guide)}</p></div>`);
  if (a.notes?.length) parts.push(`<p class="backup">${a.notes.map(esc).join('<br>')}</p>`);
  parts.push(`<div class="mini">
    ${c ? '<button class="btn" data-go="ticketBuy" style="padding:11px;margin-top:4px">이 코스로 런 패스 예약 (확인 화면으로)</button>' : ''}
    ${c ? '<button class="btn ghost" data-go="routes" style="padding:11px;margin-top:6px">편도 코스 화면에서 더 보기</button>' : ''}
    ${c ? `<button class="btn ghost" data-dinner="${esc(c.to.id)}" data-rain="${a.weather?.rain ? 'true' : 'false'}" style="padding:11px;margin-top:6px">도착 스테이션 근처 저녁 일정 다시 짜기</button>` : ''}
  </div>
  <p class="ag-meta">${a.engine === 'local'
    ? 'AI 없이 브라우저가 말 속 단어로 조건을 알아들었어요 · 코스·저녁은 편도 코스·저녁 일정 화면과 같은 계산이에요'
    : (a.engine === 'api' ? 'AI(Gemini)는' : '테스트 서버의 AI는') + ' 조건만 모았어요 · 코스·저녁은 편도 코스·저녁 일정 화면과 같은 계산으로 data/에서 골랐어요'} · 스테이션과 가게는 시안용 예시예요 · ${a.seconds}초</p>`);
  return parts.join('');
}

const who = a => a.engine === 'local' ? 'AI 없이 브라우저가 말 속 단어로 조건을 알아들었어요' : 'AI는 조건만 모았어요';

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
      windFrom: weather ? windFromDeg(weather.windDir) : 270, windMs: { strong: 10, storm: 16 }[s.sky] ?? (weather ? weather.windMs : 5),
      rain: !!a.weather?.rain, rules
    };
    const p = makePlan(stations, courses, trip, ask);
    if (!p) parts[1] = '<p class="ag-reply">말씀하신 시간으로는 달리고 공항까지 가는 계획이 나오지 않아요. 억지로 짜지 않고 가까운 대안을 찾아봤어요.</p>';
    parts.push(`<div class="ag-trip">${p ? tripPlanHtml(p, ask, trip, AREAS, rules) : noPlanHtml(ask)}</div>`);
    if (!p) parts.push(altsHtml(checkoutAlts(ask, DATA)));
  }
  if (a.notes?.length) parts.push(`<p class="backup">${a.notes.map(esc).join('<br>')}</p>`);
  parts.push(`<p class="ag-meta">${who(a)} · 시간표·코스·비용은 체크아웃 날 계획 화면과 같은 계산으로 data/에서 만들었어요 · 스테이션과 요금은 시안용 예시예요 · ${a.seconds}초</p>`);
  return parts.join('');
}

// ── 날씨·동행에 맞춘 활동 ────────────────────────────────
// AI가 모은 조건으로, 활동 화면과 같은 plan(나눠 가기는 meetUp)이 고르고 계산해요.
function activityHtml(a) {
  const s = a.slots;
  const parts = [slotSummary(s, a.assumed), `<p class="ag-reply">${esc(a.reply)}</p>`];
  if (!ACT) {
    parts.push('<p class="backup">활동 데이터를 불러오지 못했어요. 날씨·동행별 활동 화면에서 다시 해 주세요.</p>');
  } else {
    const w0 = ACT.weather || {}, R = ACT.rules;
    const w = {
      today: { rain: (w0.rainChance ?? 0) >= R.rainChance, windMs: w0.windMs ?? 5 },
      rain: { rain: true, windMs: 5 }, strong: { rain: false, windMs: 10 }, storm: { rain: true, windMs: 16 }
    }[s.sky || 'today'];
    const month = ACT.weather?.date ? Number(ACT.weather.date.slice(5, 7)) : 12;
    const q = { area: s.area, who: s.who, kid: s.kid || 'none', stroller: s.who === 'family' && !!s.stroller,
      start: s.start, hours: s.hours, wants: s.wants, rain: w.rain, windMs: w.windMs, month };
    const r = activityPlan(ACT, q);
    const m = s.split ? meetUp(ACT, q) : null;
    const box = [alertHtml(r, w, R)];
    if (m) box.push(meetHtml(m, ACT, q));
    else {
      if (s.split) box.push('<p class="rt-alert soft">오늘 날씨나 시간으로는 한 사람은 달리고 한 사람은 걸어서 같은 스테이션에서 만나는 계획이 없어요. 둘이 함께 할 수 있는 활동으로 골랐어요.</p>');
      if (r.picks.length) box.push(pickHtml(r.picks[0], ACT, q, '오늘 이렇게 해 보세요'));
      else {
        parts[1] = '<p class="ag-reply">말씀하신 조건에 맞는 활동이 제 데이터에 없어요. 지어내지 않고 가까운 대안을 찾아봤어요.</p>';
        const alts = activityAlts(q, ACT);
        box.push(altsHtml(alts.length ? alts : [{ t: '시간과 동네를 바꿔 봐도 오늘 조건에 맞는 활동이 없어요. 스테이션에서 쉬거나 다른 날로 미뤄 주세요.' }]));
      }
      if (r.picks.length > 1) box.push(`<p class="pick-head">이런 활동도 맞아요</p><ul class="ag-alts">${r.picks.slice(1).map(x => `<li>${x.icon} ${esc(x.name)} · ${esc(ACT.st[x.station].name.ko)}에서 씻어요</li>`).join('')}</ul>`);
    }
    box.push(outListHtml(r));
    parts.push(`<div class="ag-trip">${box.join('')}</div>`);
  }
  if (a.notes?.length) parts.push(`<p class="backup">${a.notes.map(esc).join('<br>')}</p>`);
  parts.push(`<p class="ag-meta">${who(a)} · 활동 고르기·시간표·금액은 날씨·동행별 활동 화면과 같은 계산으로 data/에서 만들었어요 · 그림은 AI로 만든 이미지예요 · ${a.seconds}초</p>`);
  return parts.join('');
}

// ── 주고받기 ─────────────────────────────────────────────
function meBubble(text) {
  const me = document.createElement('div'); me.className = 'bubble me'; me.textContent = text;
  chat.appendChild(me);
  me.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

function say(text, opt) { meBubble(text); return askAgent(text, opt); }

let busy = false;

// ── AI가 먼저, 없으면 규칙 기반 ─────────────────────────────
const timed = async (url, ms, init) => {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { ...init, signal: ctl.signal }); return { ok: r.ok, body: await r.json() }; }
  finally { clearTimeout(t); }
};
function setMode(m) {
  MODE = m;
  if (m === 'local') nextCheck = Date.now() + RECHECK;
  $('chatMode').textContent = { server: '🧪 AI 테스트 서버와 대화해요', api: '🤖 AI(Gemini)와 대화해요', local: '💬 지금은 AI 없이, 정해진 질문과 버튼으로 짜 드려요' }[m];
}
async function checkAi(ms = 4000) {
  const h = await timed(AI.health, ms).catch(() => null);
  setMode(h?.ok && h.body?.ok ? AI.kind : 'local');
}
// AI 답이 화면에 쓸 수 있는 모양인지
const usable = a => !!a && ['ask', 'plan'].includes(a.type) && !!TASKS[a.task] && typeof a.reply === 'string' && !!a.slots && typeof a.slots === 'object'
  && (a.type === 'plan' || Array.isArray(a.ask));
// AI에게 한 번 물어봐요. 늦거나, 거절되거나, 답이 깨졌으면 null이에요
async function askAi(text) {
  if (MODE === 'local' && Date.now() >= nextCheck) await checkAi(2500);
  if (MODE === 'local') return null;
  try {
    const r = await timed(AI.url, AI.wait, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history: state.history, slots: state.slots, asked: state.asked })
    });
    if (r.ok && usable(r.body)) return r.body;
  } catch { /* 아래에서 규칙 기반으로 넘어가요 */ }
  setMode('local'); // 1분 동안은 AI를 기다리지 않고 바로 답해요
  bubble('ai ag-fallback', '<p class="ag-meta">AI가 지금 답하지 못해서, 정해진 질문과 버튼으로 이어 갈게요. 고른 조건은 그대로예요.</p>');
  return null;
}

// opt.picked: 버튼으로 고른 말, opt.slots: 그 버튼이 정한 조건, opt.opener: 인사에서 과제를 고른 첫 말(정해진 되묻기라 AI를 부르지 않아요)
async function askAgent(text, opt = {}) {
  if (busy) return;
  busy = true;
  const input = $('chatInput'), sendBtn = $('chatSend');
  input.disabled = sendBtn.disabled = true;
  const wait = bubble('ai ag-loading', `<span class="ag-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <span>조건을 살피고 바람과 코스, 가게 데이터를 보는 중이에요 · <b class="ag-sec">0</b>초</span>`);
  wait.setAttribute('role', 'status');
  const t0 = Date.now();
  const tick = setInterval(() => { wait.querySelector('.ag-sec').textContent = Math.round((Date.now() - t0) / 1000); }, 1000);
  try {
    await ready;
    if (!DATA) await loadData(); // 처음에 못 읽었으면 한 번 더 읽어 봐요
    if (!DATA) {
      wait.remove();
      bubble('ai', '<p class="ag-reply">코스와 가게 데이터를 불러오지 못했어요. 없는 정보를 지어낼 수 없으니, 인터넷 연결을 확인하고 다시 말해 주세요.</p>');
      return;
    }
    let a = null;
    if (opt.opener) await new Promise(r => setTimeout(r, 450)); // 정해진 첫 질문. 읽을 틈을 조금 둬요
    else a = await askAi(text);
    a ||= localAnswer({ message: text, picked: opt.picked, history: state.history, slots: state.slots, asked: state.asked, lastAsk: state.lastAsk },
      { ...DATA, areas: AREAS, places: PLACES });
    wait.remove();
    if (a.engine !== 'local' && opt.slots) a.slots = { ...a.slots, ...opt.slots }; // 버튼으로 고른 값은 AI가 바꾸지 못해요
    // AI는 조건만 모으고, 코스와 저녁은 편도 코스·저녁 일정 화면과 같은 계산으로 골라요
    if (a.engine !== 'local') a = tidyAi(a, { ...DATA, areas: AREAS, places: PLACES }, text, state.slots, { asked: state.asked, picked: opt.picked });
    // 데이터에 없는 음식을 말했는데 AI가 그 말을 빠뜨렸으면, 없다고 꼭 알려요
    const none = a.engine !== 'local' && a.task === 'run' && noFood(text);
    if (none && !(a.reply + (a.notes || []).join(' ')).match(new RegExp(`${none}|data|資料`, 'i')))
      a.reply += { en: ` (My data has no places for "${none}", so I can only pick from the other kinds.)`, zh: `（我的資料裡沒有「${none}」的店，只能從其他種類裡選。）` }[a.lang]
        || ` 참고로 ${none} 가게나 메뉴는 제 데이터에 없어서, 다른 종류 중에서만 골라 드릴 수 있어요.`;
    state.history.push({ role: 'user', text });
    state.history.push({ role: 'ai', text: a.reply });
    state.slots = a.slots || state.slots;
    state.lang = a.lang || state.lang;
    state.lastAsk = a.type === 'ask' ? (a.ask || []) : [];
    if (a.type === 'ask') {
      if (a.counted) state.asked += 1;
      wireAsk(bubble('ai ag-answer', askHtml(a)), a);
    } else {
      state.asked = 0; // 조건이 다 모였으니, 다음 말(예: "비 온대, 바꿔 줘")은 새로 고치는 요청이에요
      const el = bubble('ai ag-answer', (a.task === 'checkout' ? checkoutHtml(a) : a.task === 'activity' ? activityHtml(a) : planHtml(a)) + moreHtml(a));
      el.plan = { task: a.task, slots: a.slots }; // 저장하기(js/account.js)가 읽어요
      if (el.querySelector('.ag-card > strong, .rt-title')) el.querySelector('.ag-more').insertAdjacentHTML('beforebegin', '<button type="button" class="btn ghost" data-save-plan>💾 내 계획에 저장하기</button>');
    }
  } catch (e) {
    wait.remove();
    bubble('ai', `<p class="ag-reply">답을 정리하다가 문제가 생겼어요. 아래에서 다시 골라 주세요.</p>${menuHtml()}`);
    console.error(e);
  } finally {
    clearInterval(tick);
    busy = false;
    input.disabled = sendBtn.disabled = false;
    input.focus({ preventScroll: true }); // 답 첫 줄을 읽는 자리가 밀리지 않게
  }
}

function startOver() {
  Object.assign(state, { history: [], slots: {}, asked: 0, lang: 'ko', lastAsk: [] });
  chat.querySelectorAll('.bubble, .note').forEach(el => el.remove());
  bubble('ai ag-hello', `<p class="ag-reply">${esc(T.ko.hello)}</p>${menuHtml()}`);
}

// 화면과 같은 data/를 읽어요
async function loadData() {
  const get = url => fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.json(); });
  try {
    const [st, co, trip, weather, rules, places, A, oreums, pass] = await Promise.all([get('data/stations.json'), get('data/courses.json'), get('data/trip.json'),
      get('data/weather.json').catch(() => null), get('data/weather_rules.json').catch(() => DEFAULT_RULES), get('data/places.json'),
      ...['activities', 'oreums', 'pass'].map(f => get(`data/${f}.json`).catch(() => null))]);
    AREAS = st.areas;
    PLACES = places.places;
    if (A && oreums && pass) ACT = { A, oreums, courses: co.courses, areas: st.areas, st: Object.fromEntries(st.stations.map(x => [x.id, x])),
      pass, weather, rules, windDir: weather?.windDir ?? '서풍' };
    DATA = { stations: st.stations, courses: co.courses, trip, weather, rules };
  } catch { /* 데이터를 못 읽으면 askAgent가 솔직히 말해요 */ }
  const w = DATA?.weather;
  $('chatWind').textContent = w ? `${w.windDir} ${w.windMs}m/s · 비 ${w.rainChance}%` : '불러오지 못했어요';
}

// 다른 화면의 "대화로 짜기" 버튼: 처음 여는 대화면 그 화면에 맞는 과제부터 여쭤봐요
document.addEventListener('click', e => {
  const b = e.target.closest('[data-chat-task]');
  if (b?.dataset.chatTask && !state.history.length) startTask(b.dataset.chatTask);
});

$('chatPrivacy').hidden = AI.kind === 'server'; // 테스트 서버의 말은 Google로 가지 않아요
const ready = Promise.all([loadData(), checkAi()]); // 데이터와 AI를 함께 확인하고 대화를 시작해요
// 내 기록의 "이 조건으로 다시 짜기": 조건이 다 있어서 AI를 부르지 않고 바로 계산해요
window.redoPlan = slots => { if (busy) return; startOver(); state.slots = { ...slots }; state.asked = 9; say('저장한 조건으로 다시 짜 주세요', { picked: true, opener: true }); };
window.askAgent = askAgent; // index.html의 대화 send()가 이 함수를 불러요
$('chatReset').addEventListener('click', () => { if (!busy) startOver(); });
startOver();
