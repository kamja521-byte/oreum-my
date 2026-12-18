// 짐·샤워 계획: 체크아웃 시간, 비행기 시간, 달릴 거리를 고르면
// 캐리어 맡기기 → 바람 등지고 달리기 → 도착 스테이션에서 캐리어 받고 샤워 → 공항까지 시간표와 비용을 만들어요.
// 코스는 편도 코스 찾기(js/routes.js)의 findRoutes를 그대로 써요.

import { resultKit, emptyHtml, shareText, checkHtml } from './result-kit.js';
import { findRoutes, windFromDeg, LEVELS, DEFAULT_RULES, weatherState } from './routes.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const won = n => n.toLocaleString('ko-KR') + '원';
const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const dur = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ' ' + (m % 60) + '분' : ''}` : `${m}분`;

// ── 계획 세우기 ────────────────────────────────────────
// 코스 하나와 이동 수단 하나로 시간표를 계산해요.
function schedule(r, mode, ask, trip) {
  const T = trip.times;
  const [openS, closeS] = r.from.hours.split('~');
  const arriveStart = ask.checkout + T.toStartMin;
  const dropOff = Math.max(arriveStart, toMin(openS));
  const runStart = dropOff + T.dropOffMin;
  const runEnd = runStart + r.minutes;
  const showerEnd = runEnd + T.showerMin;
  const endClose = toMin(r.to.hours.split('~')[1]);
  const go = trip.toAirport[r.to.id];
  const ride = mode === 'bus' ? go.busMin : go.taxiMin;
  const deadline = ask.flight - T.airportBeforeMin[ask.flightType];
  const spare = deadline - (showerEnd + ride);
  return {
    r, mode, ride, arriveStart, dropOff, waited: dropOff - arriveStart, runStart, runEnd, showerEnd,
    deadline, spare, ok: spare >= 0 && showerEnd <= endClose, fare: mode === 'bus' ? trip.prices.bus.won : go.taxiWon
  };
}

// 원하는 거리 → 버스 → 택시 → 더 짧은 거리 순서로, 시간 안에 들어오는 첫 계획을 골라요.
export function makePlan(stations, courses, trip, ask) {
  const kms = [ask.km, ...LEVELS.map(([km]) => km).filter(k => k < ask.km).reverse()];
  for (const km of kms) {
    // 비·센 바람이면 findRoutes가 미끄럽지 않고 덜 트인 길을, 한 단계 짧은 거리로 골라요
    const routes = findRoutes(stations, courses, { area: ask.area, km, night: false, lang: 'ko', windFrom: ask.windFrom, windMs: ask.windMs, rain: ask.rain, rules: ask.rules });
    for (const mode of ['bus', 'taxi']) {
      // 시간 안에 되는 코스가 여럿이면 ask.skip번째를 골라요("다시 받기")
      const fits = routes.map(r => schedule(r, mode, ask, trip)).filter(s => s.ok);
      if (fits.length) return { ...fits[(ask.skip || 0) % fits.length], km, shortened: km !== ask.km, alts: fits.length };
    }
  }
  return null;
}

// 시간 안에 되는 계획이 없을 때 (대화 화면 js/agent.js도 같이 써요)
export function noPlanHtml(ask) {
  return emptyHtml({
    title: '이 시간 안에 달리고 공항까지 가는 계획이 없어요',
    why: `체크아웃부터 비행기까지 ${dur(ask.flight - ask.checkout)}이라, 이 동네에서는 가장 짧은 ${LEVELS[0][0]}km를 달려도 씻고 공항에 제때 닿기 어려워요.`,
    tips: [ask.area !== 'jeju-city' ? '공항에 가까운 제주시 탑동을 골라 보세요' : '', '더 늦은 비행기 시간을 골라 보세요', '체크아웃 시간을 앞당겨 보세요', ask.flightType === 'international' ? '국제선은 공항에 2시간 전까지 가야 해서 시간이 더 빠듯해요' : ''].filter(Boolean)
  });
}

// 계획 하나를 시간표·비용·주의점으로 그려요 (대화 화면 js/agent.js도 같이 써요)
export function planHtml(p, ask, trip, areas, rules) {
  const before = trip.times.airportBeforeMin[ask.flightType];
  const r = p.r, P = trip.prices, T = trip.times;
  const area = areas.find(a => a.id === ask.area).name.ko;
  const rideName = p.mode === 'bus' ? '버스' : '택시';

  // 여유가 45분 넘으면 도착 스테이션 근처에서 점심·카페를 넣고, 그만큼 늦게 출발해요
  const lunch = p.spare >= 45;
  const margin = lunch ? 15 : p.spare;          // 공항에 미리 닿는 여유
  const leave = lunch ? p.deadline - p.ride - 15 : p.showerEnd;
  const arriveAirport = leave + p.ride;
  const endClose = toMin(r.to.hours.split('~')[1]);

  const rows = [
    [ask.checkout, '🧳', '숙소 체크아웃', `${area} 숙소에서 캐리어를 들고 나와요`],
    [p.arriveStart, '☕', `${r.from.name.ko} 도착`, p.waited > 0 ? `문 여는 ${hm(p.dropOff)}까지 ${p.waited}분 기다려요` : `캐리어를 맡기면 도착 스테이션으로 옮겨 둬요${ask.shoes ? ' · 러닝화 빌리기' : ''}`],
    ...(p.waited > 0 ? [[p.dropOff, '🔑', '캐리어 맡기기', `도착 스테이션으로 옮겨 둬요${ask.shoes ? ' · 러닝화 빌리기' : ''}`]] : []),
    [p.runStart, '🏃', `달리기 ${r.c.km}km · 약 ${r.minutes}분`, `바람을 등지고 달려요 · 가는 길: ${r.c.via.ko}`],
    [p.runEnd, '🚿', `${r.to.name.ko} 도착`, `옮겨 둔 캐리어 받고 샤워 ${T.showerMin}분 · 음료 1잔 포함`],
    ...(lunch ? [[p.showerEnd, '🍽️', leave - p.showerEnd > 150 ? '점심·카페·자유 시간' : '점심·카페',
      `${dur(leave - p.showerEnd)} · 캐리어는 도착 스테이션에 맡겨 둔 채로 다녀와요` + (leave > endClose ? ` · ${hm(endClose)} 문 닫기 전에 찾아가요` : '')]] : []),
    [leave, p.mode === 'bus' ? '🚌' : '🚕', `${rideName}로 공항`, `${r.to.name.ko}에서 ${p.ride}분`],
    [arriveAirport, '✈️', '공항 도착', `${ask.flightType === 'domestic' ? '국내선' : '국제선'}은 출발 ${dur(before)} 전까지 도착 · 여유 ${margin}분`],
    [ask.flight, '🛫', '비행기 출발', '']
  ];

  const costs = [
    [P.runPass.name + ` (${P.runPass.includes})`, P.runPass.won],
    [P.luggageMove.name, P.luggageMove.won],
    ...(ask.shoes ? [[P.shoes.name, P.shoes.won]] : []),
    [p.mode === 'bus' ? P.bus.name : `공항 가는 택시 (어림)`, p.fare]
  ];
  const total = costs.reduce((s, c) => s + c[1], 0);

  const notes = [];
  const W = weatherState(ask);
  if (W.rain) notes.push({ ok: false, t: '비 예보라 미끄럽지 않은 포장길로 골랐어요. 젖은 러닝복은 비닐에 싸서 캐리어에 넣어요' });
  if (W.strong && !W.stop) notes.push({ ok: false, t: `바람이 ${ask.windMs}m/s로 세서 탁 트이지 않은 길을 먼저 골랐어요` });
  if (r.c.km < ask.km - 1.5) notes.push({ ok: false, t: W.rain || W.strong ? `${W.rain ? '비' : '센 바람'} 때문에 ${ask.km}km 대신 ${r.c.km}km 코스로 줄였어요` : `${ask.km}km는 시간이 모자라 ${r.c.km}km 코스로 줄였어요` });
  if (p.mode === 'taxi') notes.push({ ok: false, t: `버스로는 빠듯해서 택시로 바꿨어요 (버스 ${trip.toAirport[r.to.id].busMin}분 → 택시 ${p.ride}분)` });
  if (p.spare < 20) notes.push({ ok: false, t: `공항에 여유 ${p.spare}분 남기고 도착해요. 빠듯하니 샤워를 서둘러 주세요` });
  if (p.waited > 0) notes.push({ ok: false, t: `${r.from.name.ko}는 ${hm(p.dropOff)}에 문을 열어요` });
  notes.push({ ok: true, t: '캐리어는 출발 스테이션에 맡기면 도착 스테이션에서 받아요. 들고 달릴 필요가 없어요' });
  if (!W.rain && !W.strong && r.c.km >= ask.km - 1.5 && ask.km < 8 && p.spare >= 120) notes.push({ ok: true, t: '시간이 넉넉해요. 더 길게 달려도 돼요' });

  // 강풍이면 달리기는 권하지 않고, 짐 보관과 샤워만 쓰는 길도 알려 줘요
  const alert = W.stop ? `<p class="rt-alert">🌪️ 바람이 ${ask.windMs}m/s로 아주 세요(${rules.windStop}m/s 이상). 마지막 날 해안 달리기는 권하지 않아요. 아래는 꼭 달릴 때의 가장 짧은 계획이에요. 달리지 않는다면 ${esc(r.to.name.ko)}에 캐리어만 맡기고 근처에서 쉬다가 같은 시각에 공항으로 가면 돼요. 비행기가 늦어지거나 결항될 수 있으니 항공사 안내도 확인해요.</p>` : '';
  return `${alert}
    <div class="rt-main">
      <p class="label">체크아웃 ${hm(ask.checkout)} → 비행기 ${hm(ask.flight)} · ${p.mode === 'bus' ? '버스' : '택시'} 이동</p>
      <h3 class="rt-title">${esc(r.from.name.ko)} → ${esc(r.to.name.ko)}</h3>
      <div class="rt-stats">
        <div><b>${r.c.km}km</b><small>달리기</small></div>
        <div><b>${hm(p.showerEnd)}</b><small>샤워 끝</small></div>
        <div><b>${dur(Math.max(p.spare, 0))}</b><small>남는 시간</small></div>
        <div><b>${won(total)}</b><small>예상 비용</small></div>
      </div>
      <ul class="rt-why">${notes.map(n => `<li class="${n.ok ? 'ok' : 'warn'}">${esc(n.t)}</li>`).join('')}</ul>
      <ol class="tl">${rows.map(([t, ic, title, sub]) => `
        <li><time>${hm(t)}</time><span class="tl-ic" aria-hidden="true">${ic}</span><div><strong>${esc(title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div></li>`).join('')}
      </ol>
      <div class="tp-cost">
        ${costs.map(([n, w]) => `<div><span>${esc(n)}</span><b>${won(w)}</b></div>`).join('')}
        <div class="sum"><span>합계</span><b>${won(total)}</b></div>
      </div>
      ${checkHtml(trip.check, r.c.check, r.to.check)}
      <button class="btn" data-go="ticketBuy">이 계획으로 런 패스 예약</button>
      <button class="btn ghost" data-go="routes">코스만 따로 보기</button>
    </div>`;
}

// ── 화면 ──────────────────────────────────────────────
function chipRow(key, label, values, current) {
  return `<div class="row" role="group" aria-label="${label}"><b>${label}</b>` +
    values.map(([v, text]) => `<button class="fchip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${String(current) === String(v)}">${esc(text)}</button>`).join('') +
    '</div>';
}

function init({ areas, stations }, courses, trip, weather, rules) {
  const todayMs = weather ? weather.windMs : 5;
  const todayRain = weather ? weather.rainChance >= rules.rainChance : false;
  const ask = {
    area: 'aewol', checkout: 600, flight: 1140, flightType: 'domestic', km: 8, shoes: true,
    windFrom: weather ? windFromDeg(weather.windDir) : 270, windMs: todayMs, sky: 'today', rain: todayRain, rules
  };
  const SKY_OPTS = [['today', weather ? `오늘 예보 (${weather.sky} · 비 ${weather.rainChance}% · 바람 ${todayMs}m/s)` : '오늘 예보'],
    ['rain', '☂️ 비'], ['strong', `💨 센 바람 ${rules.windStrong + 2}m/s`], ['storm', `🌪️ 강풍 ${rules.windStop + 1}m/s`]];

  function drawForm() {
    $('tpForm').innerHTML =
      chipRow('area', '숙소 동네', areas.map(a => [a.id, a.name.ko]), ask.area) +
      chipRow('checkout', '체크아웃', [[600, '10:00'], [660, '11:00'], [720, '12:00']], ask.checkout) +
      chipRow('flight', '비행기', [[840, '14:00'], [960, '16:00'], [1080, '18:00'], [1140, '19:00'], [1260, '21:00']], ask.flight) +
      chipRow('flightType', '노선', [['domestic', '국내선'], ['international', '국제선']], ask.flightType) +
      chipRow('km', '달릴 거리', LEVELS.map(([km, name]) => [km, `${name} ${km}km`]), ask.km) +
      chipRow('shoes', '러닝화', [[false, '챙겨 왔어요'], [true, '빌릴래요']], ask.shoes) +
      chipRow('sky', '그날 날씨', SKY_OPTS, ask.sky);
  }

  $('tpForm').addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (k === 'shoes') ask.shoes = v === 'true';
    else if (k === 'sky') {
      ask.sky = v;
      ask.rain = v === 'rain' || (v === 'today' && todayRain);
      ask.windMs = v === 'strong' ? rules.windStrong + 2 : v === 'storm' ? rules.windStop + 1 : todayMs;
    }
    else if (['checkout', 'flight', 'km'].includes(k)) ask[k] = Number(v);
    else ask[k] = v;
    ask.skip = 0;
    drawForm(); kit.run();
  });

  function drawPlan() {
    const out = $('tpResult');
    const p = makePlan(stations, courses, trip, ask);
    last = p;
    out.innerHTML = p ? planHtml(p, ask, trip, areas, rules) : noPlanHtml(ask);
  }

  // 결과 화면 도구: 로딩, 다시 받기(같은 시간에 되는 다른 코스), 입력 바꾸기, 친구에게 보낼 글
  const first = { ...ask };
  let last = null;
  const kit = resultKit({
    box: $('tpResult'), form: $('tpForm'), screen: 'trip', kind: '체크아웃 날 짐·샤워 계획',
    steps: ['비행기 시간에서 거꾸로 재는 중', '캐리어 맡길 스테이션 찾는 중', '샤워하고 공항 가는 길 맞추는 중'],
    draw: drawPlan,
    again() {
      if (!last || last.alts < 2) return null;
      ask.skip = ((ask.skip || 0) + 1) % last.alts;
      return ask.skip === 0 ? '처음 추천한 계획으로 돌아왔어요.' : `다른 코스로 다시 짰어요 (${ask.skip + 1}/${last.alts}).`;
    },
    copy() {
      const p = last, r = p.r;
      return shareText('체크아웃 날 짐·샤워 계획', [
        `🧳 ${hm(ask.checkout)} 체크아웃 → ✈️ ${hm(ask.flight)} 비행기`,
        `🏃 ${r.from.name.ko} → ${r.to.name.ko} ${r.c.km}km (약 ${r.minutes}분)`,
        `캐리어는 ${r.from.name.ko}에 맡기고 도착해서 ${r.to.name.ko}에서 받아요`,
        `🚿 ${hm(p.showerEnd)} 샤워 끝 → ${p.mode === 'bus' ? '🚌 버스' : '🚕 택시'}로 공항 ${p.ride}분`,
        '마지막 날도 같이 한 바퀴 달리고 가자!'
      ], 'trip');
    },
    reset() { Object.assign(ask, first); ask.skip = 0; drawForm(); }
  });

  drawForm(); kit.run({ quiet: true });
}

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

Promise.all([getJSON('data/stations.json'), getJSON('data/courses.json'), getJSON('data/trip.json'), getJSON('data/weather.json').catch(() => null), getJSON('data/weather_rules.json').catch(() => DEFAULT_RULES)])
  .then(([st, co, trip, w, rules]) => init(st, co.courses, trip, w, rules))
  .catch(() => {
    $('tpResult').innerHTML = '<p class="ores-empty">계획에 필요한 정보를 불러오지 못했어요. 파일을 바로 열었다면 웹 서버(GitHub Pages나 python -m http.server)로 열어 주세요.</p>';
  });
