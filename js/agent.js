// 대화 화면(#chat)의 AI Agent: 오늘 달릴 편도 코스와 저녁 일정
// 세 가지 방식으로 돌아가요. 답의 모양은 같아서 아래 그리기 코드를 같이 써요.
// - AI 테스트 서버(python ai-server/server.py, http://localhost:8787)로 열면: 내 컴퓨터의 claude 명령이 답해요.
// - 그 밖(GitHub Pages 등)에서는: Vercel 함수(api/agent.py)를 거쳐 Claude API가 답해요.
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
import { localAnswer } from './agent-local.js';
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
let MODE = 'local'; // 'server'(AI 테스트 서버), 'api'(Vercel 함수) 또는 'local'(브라우저)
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
    flight: '비행기 출발 (다른 시각은 직접 적어 주세요)', flightType: '노선', checkout: '체크아웃', shoes: '러닝화',
    typeOpt: { domestic: '국내선', international: '국제선' }, shoesOpt: { false: '챙겨 왔어요', true: '빌릴래요' },
    who: '누구와', kid: '아이 나이', stroller: '유모차', wants: '하고 싶은 것 (여러 개 골라도 돼요)', start: '나설 때', hours: '쓸 시간',
    whoOpt: { solo: '혼자', pair: '커플·친구', family: '아이와 가족' }, kidOpt: { '0-3': '0~3살', '4-7': '4~7살', '8-12': '8~12살' },
    strollerOpt: { true: '끌고 가요', false: '없어요' }, wantOpt: { run: '🏃 달리기', walk: '🚶 걷기·오름', sea: '🏖️ 바다 물놀이' },
    startOpt: { 10: '오전 10시', 14: '오후 2시', 16: '오후 4시' }, hoursOpt: { 1.5: '1시간 반', 2: '2시간', 3: '3시간', 4: '반나절' },
    kmOpt: { 2.5: '짧게 2.5km', 4: '보통 4km', 8: '길게 8km' }, timeOpt: { day: '낮에', night: '해 진 뒤' },
    noDinner: '저녁은 괜찮아요', partyOpt: { 1: '혼자', 2: '둘', 3: '셋 이상' },
    kind: { '시장': '시장', '해산물': '해산물', '고기·국수': '고기·국수', '카페·디저트': '카페·디저트', '가볍게': '가볍게' },
    send: '이대로 짜 주세요', any: '알아서 짜 주세요', anyMsg: '나머지는 알아서 짜 주세요',
    hello: '안녕하세요! 오늘 어디서, 얼마나 달리고 싶은지 편하게 말해 주세요. 떠나는 날 비행기 타기 전 계획도, 비 오는 날이나 아이·친구와 함께할 활동도 짜 드려요. 빠진 조건은 제가 여쭤볼게요. 어느 언어로 말해도 돼요.'
  },
  en: {
    area: 'Where', km: 'How far', time: 'When', dinner: 'Dinner after', party: 'How many',
    flight: 'Flight time (or type another time)', flightType: 'Flight type', checkout: 'Check-out', shoes: 'Running shoes',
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
    flight: '班機起飛（其他時間請直接輸入）', flightType: '航線', checkout: '退房', shoes: '跑鞋',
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
      ${checkHtml(c.check)}
    </div>`);
  if (a.dinner?.length) parts.push(`
    <div class="ag-card">
      <p class="label">달린 뒤 저녁 · 샤워 25분 뒤 출발</p>
      ${a.dinner.map((d, i) => `
        <strong>${i + 1}. ${d.icon} ${esc(nameOf(d.name, L))}</strong>
        <small>${esc(d.kind)} · ${i ? '앞 가게에서' : '도착 스테이션에서'} 걸어서 ${d.walkMin}분 · ${esc(d.hours)} · 1인 약 ${won(d.won)} · ${esc(nameOf(d.menu, L))}</small>
        ${whyList(d.reasons)}${checkHtml(d.check)}`).join('')}
    </div>`);
  if (a.guide) parts.push(`<div class="rt-guide" lang="${L === 'zh' ? 'zh-Hant' : L}"><b>${{ ko: '한국어 안내', en: 'English guide', zh: '中文說明' }[L] || '안내'}</b><p>${esc(a.guide)}</p></div>`);
  if (a.notes?.length) parts.push(`<p class="backup">${a.notes.map(esc).join('<br>')}</p>`);
  parts.push(`<div class="mini">
    ${c ? '<button class="btn" data-go="ticketBuy" style="padding:11px;margin-top:4px">이 코스로 런 패스 예약 (확인 화면으로)</button>' : ''}
    ${c ? '<button class="btn ghost" data-go="routes" style="padding:11px;margin-top:6px">편도 코스 화면에서 더 보기</button>' : ''}
    ${c ? `<button class="btn ghost" data-dinner="${esc(c.to.id)}" data-rain="${a.weather?.rain ? 'true' : 'false'}" style="padding:11px;margin-top:6px">도착 스테이션 근처 저녁 일정 다시 짜기</button>` : ''}
  </div>
  <p class="ag-meta">${a.engine === 'local'
    ? 'AI 없이 브라우저가 말 속 단어로 조건을 알아들었어요 · 코스·저녁은 편도 코스·저녁 일정 화면과 같은 계산이에요'
    : (a.engine === 'api' ? 'AI(Claude)가' : '테스트 서버의 AI가') + ' data/ 안에서만 골랐어요 · 시간·걷는 시간·바람 방향은 서버가 다시 계산했어요'} · 스테이션과 가게는 시안용 예시예요 · ${a.seconds}초</p>`);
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
      windFrom: weather ? windFromDeg(weather.windDir) : 270, windMs: weather ? weather.windMs : 5,
      rain: !!a.weather?.rain, rules
    };
    const p = makePlan(stations, courses, trip, ask);
    parts.push(`<div class="ag-trip">${p ? tripPlanHtml(p, ask, trip, AREAS, rules) : noPlanHtml(ask)}</div>`);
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
      box.push(r.picks.length ? pickHtml(r.picks[0], ACT, q, '오늘 이렇게 해 보세요') : `<p class="backup">${s.start}시에 나서서 쓸 시간 안에 다녀오고 씻을 수 있는 활동을 찾지 못했어요. 쓸 시간을 늘리거나 나설 때를 앞당겨 말해 주세요.</p>`);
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
    let a;
    const local = () => localAnswer({ message: text, history: state.history, slots: state.slots, asked: state.asked, lastAsk: state.lastAsk },
      { ...DATA, areas: AREAS, places: PLACES });
    if (MODE === 'local') {
      await new Promise(r => setTimeout(r, 450)); // 답을 읽을 틈을 조금 둬요
      a = local();
      wait.remove();
    } else {
      let res = null, err = '';
      try {
        res = await fetch(MODE === 'api' ? AGENT_API : '/api/agent', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text, history: state.history, slots: state.slots, asked: state.asked })
        });
        a = await res.json();
        if (!res.ok) err = a.error || 'AI 답을 받지 못했어요.';
      } catch { err = 'AI에 닿지 못했어요.'; }
      wait.remove();
      if (err && MODE === 'api' && res?.status !== 400) {
        // 공개 AI가 바쁘거나 닿지 않으면, 이번 말은 브라우저 방식으로 답해요
        bubble('ai ag-fallback', `<p class="ag-meta">${esc(err)} 이번에는 AI 없이 브라우저 방식으로 답할게요.</p>`);
        a = local();
      } else if (err) { bubble('ai', `<p class="ag-reply">${esc(err)}</p>`); return; }
    }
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
      bubble('ai ag-answer', a.task === 'checkout' ? checkoutHtml(a) : a.task === 'activity' ? activityHtml(a) : planHtml(a));
    }
  } catch (e) {
    wait.remove();
    bubble('ai', MODE === 'local'
      ? '<p class="ag-reply">말을 알아듣다가 문제가 생겼어요. 조금 다르게 다시 말해 주세요.</p>'
      : '<p class="ag-reply">테스트 서버에 닿지 못했어요. 서버 창이 켜져 있는지 확인해 주세요.</p>');
    if (MODE === 'local') console.error(e);
  } finally {
    clearInterval(tick);
    input.disabled = sendBtn.disabled = false;
    input.focus();
  }
}

function startOver() {
  Object.assign(state, { history: [], slots: {}, asked: 0, lang: 'ko', lastAsk: [] });
  chat.querySelectorAll('.bubble, .note').forEach(el => el.remove());
  bubble('ai', esc(T.ko.hello));
  $('chatInput').placeholder = '예: 탑동 숙소예요. 오늘 밤 가볍게 달리고 시장에서 저녁 먹고 싶어요';
}

// 데이터를 읽고 대화를 시작해요. 테스트 서버(8787)에 AI가 있으면 AI로, 없으면 브라우저 방식으로요.
async function connect() {
  const get = url => fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.json(); });
  if (location.port === AGENT_PORT) {
    const h = await get('/api/health').catch(() => null);
    if (h?.ok) MODE = 'server';
  }
  if (MODE === 'local' && AGENT_API) {
    // 공개 AI가 켜져 있는지 4초만 기다려 봐요. 꺼져 있으면 브라우저 방식으로 해요
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
    const h = await fetch(AGENT_API, { signal: ctl.signal }).then(r => r.json()).catch(() => null);
    clearTimeout(t);
    if (h?.ok) MODE = 'api';
  }
  try {
    const [st, co, trip, weather, rules, places] = await Promise.all([get('data/stations.json'), get('data/courses.json'), get('data/trip.json'),
      get('data/weather.json').catch(() => null), get('data/weather_rules.json').catch(() => DEFAULT_RULES), get('data/places.json')]);
    AREAS = st.areas;
    PLACES = places.places;
    DATA = { stations: st.stations, courses: co.courses, trip, weather, rules };
    const [A, oreums, pass] = await Promise.all([get('data/activities.json'), get('data/oreums.json'), get('data/pass.json')]);
    ACT = { A, oreums, courses: co.courses, areas: st.areas, st: Object.fromEntries(st.stations.map(x => [x.id, x])),
      pass, weather, rules, windDir: weather?.windDir ?? '서풍' };
  } catch {
    if (MODE === 'local') return; // 데이터 없이는 브라우저 방식이 돌 수 없어서 시안 대화를 그대로 둬요
  }
  window.askAgent = askAgent; // index.html의 대화 send()가 이 함수를 불러요
  const note = document.createElement('p');
  note.className = 'ag-on';
  note.innerHTML = (MODE === 'server'
    ? '🧪 AI 테스트 서버에 연결됐어요. 오늘 달릴 코스·저녁, 체크아웃 날 짐·샤워·공항 계획, 날씨·동행에 맞춘 활동까지 대화로 짜요. 빠진 조건은 AI가 되물어요.'
    : MODE === 'api'
    ? '🤖 AI(Claude)와 대화해요. 오늘 달릴 코스·저녁, 체크아웃 날 짐·샤워·공항 계획, 날씨·동행에 맞춘 활동까지 짜요. 빠진 조건은 AI가 되물어요. 코스·시간·걷는 시간은 서버가 데이터로 다시 계산해요.'
    : '💬 AI 없이 돌아가는 대화예요. 말 속 단어(한국어·영어·중국어)로 조건을 알아듣고, 모르는 건 버튼으로 여쭤봐요. 코스·저녁, 체크아웃 날 계획, 날씨·동행에 맞춘 활동을 짜요.')
    + ' <button type="button" class="ag-reset">처음부터 다시</button>';
  note.querySelector('.ag-reset').addEventListener('click', startOver);
  chat.prepend(note);
  startOver(); // 시안 대화는 지우고 새 대화로 시작해요
}
connect();
