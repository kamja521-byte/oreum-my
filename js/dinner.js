// 저녁 일정 잇기: data/stations.json, data/places.json을 읽어
// 도착 스테이션, 달리기 끝나는 시각, 먹고 싶은 것, 쓸 시간, 인원, 메뉴판 언어를 고르면
// 샤워 → 저녁 → 카페·시장으로 걸어서 이어지는 일정을 지도와 함께 보여 줘요.

import { withKo, DEFAULT_RULES } from './routes.js';
import { resultKit, emptyHtml, shareText, checkHtml } from './result-kit.js';
import { favBtn } from './fav.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const hm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const won = n => n.toLocaleString('ko-KR') + '원';

const SHOWER_MIN = 25;
const M_PER_UNIT = 25;   // 지도 1칸 ≈ 25m
const WALK_M_PER_MIN = 70; // 신호·골목 포함 걷는 속도
const MAX_WALK = 15;     // 도착 스테이션에서 걸어서 15분 안
const RAIN_WALK = 10;    // 비 오면 걷는 거리를 10분 안으로 줄여요
const MEALS = ['시장', '해산물', '고기·국수', '가볍게'];

export const walkMin = (a, b) => Math.max(2, Math.round(Math.hypot(a.x - b.x, a.y - b.y) * M_PER_UNIT / WALK_M_PER_MIN));

// ── 일정 고르기 ────────────────────────────────────────
// ask = { station, arrive(분), want, budget(분), party(1|2|4), lang }
function visit(p, from, t, ask, end) {
  const walk = walkMin(from, p);
  const [o, c] = p.hours.split('~').map(toMin);
  const start = Math.max(t + walk, o);
  const leave = start + p.stayMin;
  return { p, walk, start, leave, waited: start - (t + walk), fits: start - (t + walk) <= 20 && leave <= c - 10 && leave <= end, closeIn: c - leave }; // 마감 10분 전에는 나와요
}

function scoreOf(v, ask, prefer) {
  const p = v.p;
  let s = -v.walk / 3;
  s += prefer(p.kind);
  if (ask.lang !== 'ko') s += p.langs.includes(ask.lang) ? 2 : -2.5;
  if (ask.party === 1 && !p.soloOk) s -= 7; // 2인분부터 받는 곳은 혼자면 거의 못 가요
  if (ask.party >= 3 && !p.groupOk) s -= 4;
  if (v.closeIn < 30) s -= 1;
  if (v.waited > 0) s -= v.waited / 10;
  return s;
}

export function planEvening(station, places, ask, pinId) {
  const t0 = ask.arrive + SHOWER_MIN;
  const end = ask.arrive + ask.budget;
  // 비 오면 지붕 없는 야외 자리는 빼고, 걷는 거리도 줄여요
  const maxWalk = ask.rain ? RAIN_WALK : MAX_WALK;
  const near = places.filter(p => p.area === station.area && walkMin(station, p) <= maxWalk && !(ask.rain && p.outdoor));

  // 첫 곳: 고른 종류를 가장 먼저, 카페를 고르지 않았다면 식사 되는 곳을 먼저
  const firstPrefer = k => (k === ask.want ? 5 : 0) + (ask.want !== '카페·디저트' && MEALS.includes(k) ? 1 : 0);
  const firsts = near.map(p => visit(p, station, t0, ask, end)).filter(v => v.fits)
    .map(v => ({ ...v, score: scoreOf(v, ask, firstPrefer) }))
    .sort((a, b) => b.score - a.score);
  if (!firsts.length) return null;
  const first = firsts.find(v => v.p.id === pinId) || firsts[0];

  // 두 번째 곳: 식사 뒤엔 카페·디저트나 시장, 카페 뒤엔 식사
  const secondPrefer = k => k === first.p.kind ? -10
    : MEALS.includes(first.p.kind) ? (k === '카페·디저트' ? 3 : k === '시장' ? 2 : -3)
    : (MEALS.includes(k) ? 3 : -3);
  const second = near.filter(p => p !== first.p).map(p => visit(p, first.p, first.leave, ask, end)).filter(v => v.fits)
    .map(v => ({ ...v, score: scoreOf(v, ask, secondPrefer) }))
    .filter(v => v.score > -4)
    .sort((a, b) => b.score - a.score)[0] || null;

  return { t0, end, stops: second ? [first, second] : [first], others: firsts.filter(v => v !== first).slice(0, 3) };
}

// ── 이유와 안내 ────────────────────────────────────────
const LANG_NAME = { en: 'English', zh: '中文' };
export function reasons(v, ask, idx) {
  const p = v.p, out = [];
  if (idx === 0 && p.kind === ask.want) out.push({ ok: true, t: `먹고 싶다고 고른 종류(${ask.want})와 같아요` });
  out.push({ ok: true, t: `${idx ? '앞 가게' : '스테이션'}에서 걸어서 ${v.walk}분` });
  if (ask.lang !== 'ko') out.push(p.langs.includes(ask.lang) ? { ok: true, t: `${LANG_NAME[ask.lang]} 메뉴판이 있어요` } : { ok: false, t: `${LANG_NAME[ask.lang]} 메뉴판이 없어요. 사진 메뉴로 주문해요` });
  if (ask.party === 1) out.push(p.soloOk ? { ok: true, t: '혼자 가도 편한 곳이에요' } : { ok: false, t: '2인분부터 주문받아요' });
  if (ask.party >= 3 && !p.groupOk) out.push({ ok: false, t: '자리가 좁아 여럿이 앉기 어려워요' });
  if (v.waited > 0) out.push({ ok: false, t: `${p.hours.split('~')[0]}에 문을 열어 ${v.waited}분 기다려요` });
  if (v.closeIn < 30) out.push({ ok: false, t: `나올 때 문 닫기 ${v.closeIn}분 전이에요` });
  if (ask.rain) out.push({ ok: true, t: '지붕 있는 곳이라 비를 피해 앉을 수 있어요' });
  return out;
}

export function guide(station, plan, ask) {
  const L = ask.lang === 'ko' ? 'ko' : ask.lang;
  const [a, b] = plan.stops;
  // 영어·중국어에서는 가게 이름과 메뉴 뒤에 한국어를 함께 적어 간판을 찾고 그대로 주문할 수 있게 해요
  const n = s => withKo(s.p.name, L), m = s => withKo(s.p.menu, L);
  const rain = !ask.rain ? '' : { ko: ' 비가 오니 스테이션에서 우산을 빌려 가요.', en: ' It is raining, so borrow an umbrella at the station.', zh: '下雨了，記得在站點借雨傘。' }[L];
  if (L === 'en') return `Shower at ${withKo(station.name, L)}, then walk ${a.walk} min to ${n(a)} for ${m(a)}.` + (b ? ` After that, walk ${b.walk} min to ${n(b)} for ${m(b)}.` : '') + rain;
  if (L === 'zh') return `在${withKo(station.name, L)}洗完澡後，步行${a.walk}分鐘到${n(a)}，可以吃${m(a)}。` + (b ? `之後步行${b.walk}分鐘到${n(b)}，嘗嘗${m(b)}。` : '') + rain;
  return `${station.name.ko}에서 샤워하고 ${a.walk}분 걸어 ${n(a)}에 가요(대표 메뉴: ${m(a)}).` + (b ? ` 그다음 ${b.walk}분 걸어 ${n(b)}에 가요(대표 메뉴: ${m(b)}).` : '') + rain;
}

// ── 지도 (도착 스테이션 둘레를 크게) ─────────────────────
function seaClose(area) {
  const endX = Number(area.coast.trim().split(/[\s,]+/).slice(-2)[0]);
  const top = area.sea !== 'south';
  return top ? (endX > 170 ? 'L340 0 L0 0 Z' : 'L0 0 L340 0 Z') : (endX > 170 ? 'L340 200 L0 200 Z' : 'L0 200 L340 200 Z');
}

function mapSvg(area, station, places, plan, ask) {
  const pts = [station, ...plan.stops.map(s => s.p)];
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const pad = 12;
  let w = Math.max(Math.max(...xs) - Math.min(...xs) + pad * 2, 64);
  let h = Math.max(Math.max(...ys) - Math.min(...ys) + pad * 2, w * 200 / 340);
  w = Math.max(w, h * 340 / 200); h = w * 200 / 340;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const vb = [cx - w / 2, cy - h / 2, w, h].map(n => +n.toFixed(1));
  const k = w / 340; // 글자·선 굵기를 확대에 맞춰 줄여요
  const L = ask.lang === 'ko' ? 'ko' : ask.lang;
  const line = pts.map(p => `${p.x},${p.y}`).join(' ');
  const others = places.filter(p => p.area === area.id && !plan.stops.some(s => s.p === p));
  // 이름표는 핀 아래나 위 중 다른 이름표·핀과 겹치지 않는 쪽에 달아요
  const placed = [];
  const hit = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  const pins = pts.map(p => ({ x1: p.x - 9 * k, x2: p.x + 9 * k, y1: p.y - 9 * k, y2: p.y + 9 * k }));
  // 영어·중국어일 때는 이름 아래에 한국어 이름을 작게 한 줄 더 적어요
  const two = L !== 'ko';
  const lbl = (p, name, cls) => {
    const text = name[L];
    const wide = Math.max(text.length * (/[a-z]/i.test(text) ? 3.4 : 6), two ? name.ko.length * 5 : 0);
    const half = wide * k;
    const box = dy => ({ x1: p.x - half, x2: p.x + half, y1: p.y + dy - 11 * k, y2: p.y + dy + (two ? 14 : 2) * k });
    const tries = two ? [22, -26, 50, -54] : [22, -14, 36, -28];
    const dy = tries.map(d => d * k).find(d => ![...placed, ...pins].some(b => hit(box(d), b))) ?? 22 * k;
    placed.push(box(dy));
    const ko = two ? `<tspan x="${p.x}" dy="${(12 * k).toFixed(2)}" class="rt-ko" style="font-size:${(10 * k).toFixed(2)}px">${esc(name.ko)}</tspan>` : '';
    return `<text x="${p.x}" y="${p.y + dy}" text-anchor="middle" class="${cls}" style="font-size:${(12 * k).toFixed(2)}px;stroke-width:${(3 * k).toFixed(2)}px">${esc(text)}${ko}</text>`;
  };
  return `<svg viewBox="${vb.join(' ')}" role="img" aria-label="저녁 일정 지도: ${esc(station.name.ko)}에서 ${plan.stops.map(s => esc(s.p.name.ko)).join(', ')}까지 걸어서">
    <rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="#2b4a3a"/>
    <path d="${area.coast} ${seaClose(area)}" fill="#1d3a48"/>
    <path d="${area.coast}" fill="none" stroke="#5f7d6c" stroke-width="${2 * k}"/>
    ${others.map(p => `<circle cx="${p.x}" cy="${p.y}" r="${3 * k}" fill="#7f969c"/>`).join('')}
    <polyline points="${line}" fill="none" stroke="#f2a57e" stroke-width="${4 * k}" stroke-dasharray="${6 * k} ${5 * k}" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${station.x}" cy="${station.y}" r="${9 * k}" fill="#fff"/><text x="${station.x}" y="${station.y + 4 * k}" text-anchor="middle" style="font-size:${(11 * k).toFixed(2)}px">🚿</text>
    ${plan.stops.map((s, i) => `<circle cx="${s.p.x}" cy="${s.p.y}" r="${9 * k}" fill="#f2a57e"/><text x="${s.p.x}" y="${s.p.y + 4 * k}" text-anchor="middle" style="font-size:${(11 * k).toFixed(2)}px;font-weight:800" fill="#17252b">${i + 1}</text>`).join('')}
    ${lbl(station, station.name, 'rt-lbl')}
    ${plan.stops.map(s => lbl(s.p, s.p.name, 'rt-lbl end')).join('')}
  </svg>`;
}

// ── 화면 ──────────────────────────────────────────────
function chipRow(key, label, values, current) {
  return `<div class="row" role="group" aria-label="${label}"><b>${label}</b>` +
    values.map(([v, text]) => `<button class="fchip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${String(current) === String(v)}">${esc(text)}</button>`).join('') +
    '</div>';
}

function init({ areas, stations }, places, weather, rules) {
  const st = id => stations.find(s => s.id === id);
  const todayRain = weather ? weather.rainChance >= rules.rainChance : false;
  const ask = { area: 'jeju-city', station: 'dongmun', arrive: 1110, want: '시장', budget: 150, party: 2, lang: 'en', sky: 'today', rain: todayRain };
  const SKY_OPTS = [['today', weather ? `오늘 예보 (${weather.sky} · 비 ${weather.rainChance}%)` : '오늘 예보'], ['rain', '☂️ 비 와요'], ['dry', '☀️ 비 안 와요']];
  let pin = null;

  function drawForm() {
    $('dnForm').innerHTML =
      chipRow('area', '동네', areas.map(a => [a.id, a.name.ko]), ask.area) +
      chipRow('station', '스테이션', stations.filter(s => s.area === ask.area).map(s => [s.id, s.name.ko]), ask.station) +
      chipRow('arrive', '달리기 끝', [[1050, '17:30'], [1110, '18:30'], [1170, '19:30'], [1230, '20:30']], ask.arrive) +
      chipRow('want', '먹고 싶은', [['시장', '🏮 시장'], ['해산물', '🐟 해산물'], ['고기·국수', '🍜 고기·국수'], ['카페·디저트', '🍰 카페·디저트'], ['가볍게', '🥣 가볍게']], ask.want) +
      chipRow('budget', '쓸 시간', [[90, '1시간 반'], [150, '2시간 반'], [240, '넉넉히']], ask.budget) +
      chipRow('party', '인원', [[1, '혼자'], [2, '2명'], [4, '3~4명']], ask.party) +
      chipRow('lang', '메뉴판', [['ko', '상관없음'], ['en', 'English'], ['zh', '中文']], ask.lang) +
      chipRow('sky', '날씨', SKY_OPTS, ask.sky);
  }

  $('dnForm').addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (['arrive', 'budget', 'party'].includes(k)) ask[k] = Number(v);
    else if (k === 'sky') { ask.sky = v; ask.rain = v === 'rain' || (v === 'today' && todayRain); }
    else ask[k] = v;
    if (k === 'area') { // 동네를 바꾸면 걸어갈 가게가 가장 많은 스테이션부터
      const nearCount = s => places.filter(p => p.area === s.area && walkMin(s, p) <= MAX_WALK).length;
      ask.station = stations.filter(s => s.area === v).sort((a, b) => nearCount(b) - nearCount(a))[0].id;
    }
    pin = null; altIdx = 0;
    drawForm(); kit.run();
  });

  $('dnResult').addEventListener('click', e => {
    const b = e.target.closest('[data-pin]'); if (!b) return;
    pin = b.dataset.pin; altIdx = 0; kit.run({ quiet: true });
    $('dnMap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  // 편도 코스 결과의 "달린 뒤 저녁 일정 잇기" 버튼: 그 도착 스테이션으로 열어요
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-dinner]'); if (!b) return;
    const s = st(b.dataset.dinner); if (!s) return;
    ask.area = s.area; ask.station = s.id; pin = null;
    if (b.dataset.rain) { ask.rain = b.dataset.rain === 'true'; ask.sky = ask.rain ? 'rain' : 'dry'; } // 편도 코스에서 고른 날씨를 이어 받아요
    altIdx = 0; drawForm(); kit.run({ quiet: true });
    location.hash = 'dinner';
  });

  function draw() {
    const station = st(ask.station);
    const area = areas.find(a => a.id === station.area);
    const plan = planEvening(station, places, ask, pin);
    last = plan && { plan, station };
    if (plan && !pin) firsts = [plan.stops[0].p.id, ...plan.others.map(v => v.p.id)];
    if (!plan) {
      $('dnMap').innerHTML = '';
      $('dnResult').innerHTML = emptyHtml({
        title: '씻고 나서 갈 수 있는 저녁 가게가 없어요',
        why: `${hm(ask.arrive + SHOWER_MIN)} 이후 ${station.name.ko} 근처${ask.rain ? `(비 와서 걸어서 ${RAIN_WALK}분 안, 지붕 있는 곳만)` : ''}에 문을 연 곳을 찾지 못했어요.`,
        tips: ['달리기 끝나는 시각을 앞당겨 보세요', '같은 동네의 다른 스테이션을 골라 보세요', ask.rain ? '날씨를 "비 안 와요"로 바꾸면 걸어서 조금 더 먼 곳까지 찾아요' : '먹고 싶은 것을 바꿔 보세요']
      });
      return;
    }
    const L = ask.lang;
    const perPerson = plan.stops.reduce((s, v) => s + v.p.won, 0);
    const finish = plan.stops[plan.stops.length - 1].leave;
    const rows = [
      [ask.arrive, '🏁', `${station.name.ko} 도착`, `샤워 ${SHOWER_MIN}분 · 사물함에서 짐 꺼내기`],
      ...plan.stops.map((s, i) => [s.start, s.p.icon, `${i + 1}. ${s.p.name.ko}`, `걸어서 ${s.walk}분 · ${s.p.stayMin}분 머물기 · ${s.p.menu.ko} · 1인 약 ${won(s.p.won)}`]),
      [finish, '🌙', '일정 끝', plan.end - finish >= 10 ? `쓸 시간 안에서 ${plan.end - finish}분 남아요` : '쓸 시간에 딱 맞춰 끝나요']
    ];

    $('dnMap').innerHTML = mapSvg(area, station, places, plan, ask);
    $('dnResult').innerHTML = `
      <div class="rt-main">
        <p class="label">달리기 끝 ${hm(ask.arrive)} → 샤워 → ${plan.stops.length}곳 · ${ask.party === 1 ? '혼자' : ask.party === 2 ? '2명' : '3~4명'}${ask.rain ? ' · ☂️ 비' : ''}</p>
        <h3 class="rt-title">${plan.stops.map(s => esc(s.p.name.ko)).join(' → ')}</h3>
        <div class="rt-stats">
          <div><b>${plan.stops.reduce((s, v) => s + v.walk, 0)}분</b><small>걷는 시간</small></div>
          <div><b>${hm(plan.stops[0].start)}</b><small>저녁 시작</small></div>
          <div><b>${hm(finish)}</b><small>일정 끝</small></div>
          <div><b>${won(perPerson)}</b><small>1인 어림</small></div>
        </div>
        ${plan.stops.map((s, i) => `<p class="dn-stop"><b>${i + 1}. ${esc(s.p.name.ko)}</b>${L !== 'ko' ? ` <span lang="${L === 'zh' ? 'zh-Hant' : 'en'}">${esc(s.p.name[L])}</span>` : ''}</p>
          <ul class="rt-why">${reasons(s, ask, i).map(x => `<li class="${x.ok ? 'ok' : 'warn'}">${esc(x.t)}</li>`).join('')}</ul>${checkHtml(s.p.check)}${favBtn('place', s.p.id, s.p.name.ko)}`).join('')}
        ${plan.stops[0].p.kind !== ask.want && !plan.stops.some(s => s.p.kind === ask.want) ? `<p class="backup">조건에 맞는 ${esc(ask.want)} 가게가 근처에 없어서 비슷한 곳으로 골랐어요.</p>` : ''}
        ${ask.rain ? `<p class="backup">☂️ 비 예보라 지붕 없는 야외 자리(${places.filter(p => p.outdoor && p.area === station.area).map(p => esc(p.name.ko)).join(', ') || '없음'})는 빼고, 걸어서 ${RAIN_WALK}분 안의 실내만 골랐어요.</p>` : ''}
        ${plan.stops.length === 1 ? '<p class="backup">쓸 시간 안에 한 곳 더 들르기는 어려워서 한 곳만 넣었어요. 쓸 시간을 늘리면 카페나 시장을 더해 드려요.</p>' : ''}
        <div class="rt-guide" lang="${L === 'zh' ? 'zh-Hant' : L}"><b>${{ ko: '한국어 안내', en: 'English guide', zh: '中文說明' }[L]}</b><p>${esc(guide(station, plan, ask))}</p></div>
        <ol class="tl">${rows.map(([t, ic, title, sub]) => `
          <li><time>${hm(t)}</time><span class="tl-ic" aria-hidden="true">${ic}</span><div><strong>${esc(title)}</strong><small>${esc(sub)}</small></div></li>`).join('')}
        </ol>
      </div>
      ${plan.others.length ? `<p class="pick-head">첫 곳을 바꾸고 싶다면</p>
      <ol class="picks">${plan.others.map(v => `
        <li class="pick">
          <span class="rank">${v.p.icon}</span>
          <div class="grow">
            <strong>${esc(v.p.name.ko)}</strong>
            <div class="meta">${esc(v.p.kind)} · 걸어서 ${v.walk}분 · ${esc(v.p.hours)} · 1인 약 ${won(v.p.won)}</div>
            <button class="more" data-pin="${esc(v.p.id)}">이곳으로 일정 다시 짜기 ›</button>
          </div>
        </li>`).join('')}</ol>` : ''}`;
  }

  // 결과 화면 도구: 로딩, 다시 받기(첫 가게를 다음 후보로), 입력 바꾸기, 친구에게 보낼 글
  const first = { ...ask };
  let last = null, firsts = [], altIdx = 0;
  const kit = resultKit({
    box: $('dnResult'), form: $('dnForm'), screen: 'dinner', kind: '달린 뒤 저녁 일정', dim: [$('dnMap')],
    steps: ['샤워 끝나는 시간 계산하는 중', '걸어갈 수 있는 가게 찾는 중', '문 닫기 전에 돌 순서 정하는 중'],
    draw,
    again() {
      if (firsts.length < 2) return null;
      altIdx = (altIdx + 1) % firsts.length;
      pin = altIdx ? firsts[altIdx] : null;
      return altIdx === 0 ? '처음 추천한 일정으로 돌아왔어요.' : `첫 가게를 바꿔 다시 짰어요 (${altIdx + 1}/${firsts.length}).`;
    },
    copy() {
      const { plan, station } = last;
      const per = plan.stops.reduce((s, v) => s + v.p.won, 0);
      return shareText('달린 뒤 저녁 일정', [
        `🏁 ${hm(ask.arrive)} ${station.name.ko} 도착 → 샤워`,
        ...plan.stops.map((s, i) => `${i + 1}. ${s.p.icon} ${s.p.name.ko} (${hm(s.start)}, 걸어서 ${s.walk}분 · ${s.p.menu.ko})`),
        `1인 약 ${won(per)} · ${hm(plan.stops[plan.stops.length - 1].leave)}에 끝나요`,
        '달리고 같이 먹자!'
      ], 'dinner');
    },
    reset() { Object.assign(ask, first); pin = null; altIdx = 0; drawForm(); }
  });

  drawForm(); kit.run({ quiet: true });
}

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

Promise.all([getJSON('data/stations.json'), getJSON('data/places.json'), getJSON('data/weather.json').catch(() => null), getJSON('data/weather_rules.json').catch(() => DEFAULT_RULES)])
  .then(([st, pl, w, rules]) => init(st, pl.places, w, rules))
  .catch(() => {
    $('dnResult').innerHTML = '<p class="ores-empty">가게 정보를 불러오지 못했어요. 파일을 바로 열었다면 웹 서버(GitHub Pages나 python -m http.server)로 열어 주세요.</p>';
  });
