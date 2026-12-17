// 짐·샤워 계획: 체크아웃 시간, 비행기 시간, 달릴 거리를 고르면
// 캐리어 맡기기 → 바람 등지고 달리기 → 도착 스테이션에서 캐리어 받고 샤워 → 공항까지 시간표와 비용을 만들어요.
// 코스는 편도 코스 찾기(js/routes.js)의 findRoutes를 그대로 써요.

import { findRoutes, windFromDeg, LEVELS } from './routes.js';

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
    const routes = findRoutes(stations, courses, { area: ask.area, km, night: false, lang: 'ko', windFrom: ask.windFrom, windMs: ask.windMs });
    for (const mode of ['bus', 'taxi']) {
      const fit = routes.map(r => schedule(r, mode, ask, trip)).find(s => s.ok);
      if (fit) return { ...fit, km, shortened: km !== ask.km };
    }
  }
  return null;
}

// ── 화면 ──────────────────────────────────────────────
function chipRow(key, label, values, current) {
  return `<div class="row" role="group" aria-label="${label}"><b>${label}</b>` +
    values.map(([v, text]) => `<button class="fchip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${String(current) === String(v)}">${esc(text)}</button>`).join('') +
    '</div>';
}

function init({ areas, stations }, courses, trip, weather) {
  const ask = {
    area: 'aewol', checkout: 600, flight: 1140, flightType: 'domestic', km: 8, shoes: true,
    windFrom: weather ? windFromDeg(weather.windDir) : 270, windMs: weather ? weather.windMs : 5
  };

  function drawForm() {
    $('tpForm').innerHTML =
      chipRow('area', '숙소 동네', areas.map(a => [a.id, a.name.ko]), ask.area) +
      chipRow('checkout', '체크아웃', [[600, '10:00'], [660, '11:00'], [720, '12:00']], ask.checkout) +
      chipRow('flight', '비행기', [[840, '14:00'], [960, '16:00'], [1080, '18:00'], [1140, '19:00'], [1260, '21:00']], ask.flight) +
      chipRow('flightType', '노선', [['domestic', '국내선'], ['international', '국제선']], ask.flightType) +
      chipRow('km', '달릴 거리', LEVELS.map(([km, name]) => [km, `${name} ${km}km`]), ask.km) +
      chipRow('shoes', '러닝화', [[false, '챙겨 왔어요'], [true, '빌릴래요']], ask.shoes);
  }

  $('tpForm').addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (k === 'shoes') ask.shoes = v === 'true';
    else if (['checkout', 'flight', 'km'].includes(k)) ask[k] = Number(v);
    else ask[k] = v;
    drawForm(); drawPlan();
  });

  function drawPlan() {
    const out = $('tpResult');
    const before = trip.times.airportBeforeMin[ask.flightType];
    const p = makePlan(stations, courses, trip, ask);
    if (!p) {
      out.innerHTML = `<p class="ores-empty">체크아웃부터 비행기까지 ${dur(ask.flight - ask.checkout)}이라, 이 동네에서는 ${LEVELS[0][0]}km를 달려도 씻고 공항까지 가기 어려워요. 공항에 가까운 제주시 탑동을 골라 보거나 비행기 시간을 늦춰 보세요.</p>`;
      return;
    }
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
    if (r.c.km < ask.km - 1.5) notes.push({ ok: false, t: `${ask.km}km는 시간이 모자라 ${r.c.km}km 코스로 줄였어요` });
    if (p.mode === 'taxi') notes.push({ ok: false, t: `버스로는 빠듯해서 택시로 바꿨어요 (버스 ${trip.toAirport[r.to.id].busMin}분 → 택시 ${p.ride}분)` });
    if (p.spare < 20) notes.push({ ok: false, t: `공항에 여유 ${p.spare}분 남기고 도착해요. 빠듯하니 샤워를 서둘러 주세요` });
    if (p.waited > 0) notes.push({ ok: false, t: `${r.from.name.ko}는 ${hm(p.dropOff)}에 문을 열어요` });
    notes.push({ ok: true, t: '캐리어는 출발 스테이션에 맡기면 도착 스테이션에서 받아요. 들고 달릴 필요가 없어요' });
    if (r.c.km >= ask.km - 1.5 && ask.km < 8 && p.spare >= 120) notes.push({ ok: true, t: '시간이 넉넉해요. 더 길게 달려도 돼요' });

    out.innerHTML = `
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
        <button class="btn" data-go="ticketBuy">이 계획으로 런 패스 예약</button>
        <button class="btn ghost" data-go="routes">코스만 따로 보기</button>
      </div>`;
  }

  drawForm(); drawPlan();
}

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

Promise.all([getJSON('data/stations.json'), getJSON('data/courses.json'), getJSON('data/trip.json'), getJSON('data/weather.json').catch(() => null)])
  .then(([st, co, trip, w]) => init(st, co.courses, trip, w))
  .catch(() => {
    $('tpResult').innerHTML = '<p class="ores-empty">계획에 필요한 정보를 불러오지 못했어요. 파일을 바로 열었다면 웹 서버(GitHub Pages나 python -m http.server)로 열어 주세요.</p>';
  });
