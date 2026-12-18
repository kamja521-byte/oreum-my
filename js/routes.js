// 편도 코스 찾기: data/stations.json, data/courses.json, data/weather.json을 읽어
// 동네·거리·시간대·언어·바람을 고르면 바람을 등지는 방향으로 출발·도착 스테이션을 정해 코스 3개를 보여 줘요.

import { resultKit, emptyHtml, shareText, checkHtml } from './result-kit.js';
import { favBtn } from './fav.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);

// ── 방향 ──────────────────────────────────────────────
// 각도는 북쪽 0°, 동쪽 90°처럼 시계 방향으로 재요.
const DIRS = {
  ko: ['북', '북동', '동', '남동', '남', '남서', '서', '북서'],
  en: ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'],
  zh: ['北', '東北', '東', '東南', '南', '西南', '西', '西北']
};
const sector = deg => Math.round(((deg % 360) + 360) % 360 / 45) % 8;
const dirName = (deg, lang) => DIRS[lang][sector(deg)];
export const windName = (fromDeg, lang) => lang === 'ko' ? DIRS.ko[sector(fromDeg)] + '풍'
  : lang === 'en' ? DIRS.en[sector(fromDeg)] + ' wind' : DIRS.zh[sector(fromDeg)] + '風';

// "서풍" → 바람이 불어오는 쪽 270°
export function windFromDeg(koName) {
  const i = DIRS.ko.indexOf(String(koName).replace(/풍$/, ''));
  return i < 0 ? 270 : i * 45;
}

// 지도 위 두 점 사이의 진행 방향 (y는 아래로 커져요)
export const heading = (p, q) => ((Math.atan2(q.x - p.x, -(q.y - p.y)) * 180 / Math.PI) + 360) % 360;

// ── 코스 고르기 ────────────────────────────────────────
// 체력 단계 = 거리 선택 (docs/화면목록.md 2. 코스: 짧게 2.5km / 보통 4km / 길게 8km). 1km당 분
export const LEVELS = [[2.5, '짧게'], [4, '보통'], [8, '길게']];
const TARGET_PACE = { 2.5: 7.0, 4: 6.5, 8: 6.0 };

// ── 비·강풍 ───────────────────────────────────────────
// 기준은 data/weather_rules.json에 있어요. 파일을 못 읽으면 이 값을 써요.
export const DEFAULT_RULES = { rainChance: 60, windStrong: 8, windStop: 14, rainPaceSlowerMin: 0.3 };
export function weatherState(ask) {
  const R = ask.rules || DEFAULT_RULES;
  return { R, rain: !!ask.rain, strong: ask.windMs >= R.windStrong, stop: ask.windMs >= R.windStop };
}
// 비가 오거나 바람이 세면 고른 단계보다 한 단계 짧은 거리를 기준으로 골라요
export function targetKm(ask) {
  const w = weatherState(ask);
  if (!w.rain && !w.strong) return ask.km;
  const kms = LEVELS.map(([km]) => km), i = kms.indexOf(ask.km);
  return i > 0 ? kms[i - 1] : ask.km;
}

// ask = { area, km(2.5|4|8), night(bool), lang('ko'|'en'|'zh'), windFrom(°), windMs, rain(bool), rules }
export function findRoutes(stations, courses, ask) {
  const st = Object.fromEntries(stations.map(s => [s.id, s]));
  const W = weatherState(ask);
  const target = targetKm(ask);
  const toward = (ask.windFrom + 180) % 360; // 바람이 불어 가는 쪽
  const calm = ask.windMs < 2;
  const windW = Math.min(ask.windMs / 5, 1.6);

  const pool = courses.filter(c => c.area === ask.area && !(ask.night && c.lit === 'none'));

  const scored = pool.map(c => {
    // 두 방향 중 바람을 더 등지는 쪽을 골라요
    const forward = { from: st[c.a], to: st[c.b], pts: c.path || [] };
    const back = { from: st[c.b], to: st[c.a], pts: (c.path || []).slice().reverse() };
    const tailOf = d => Math.cos((heading(d.from, d.to) - toward) * Math.PI / 180);
    const dir = tailOf(forward) >= tailOf(back) ? forward : back;
    const run = heading(dir.from, dir.to);
    const tail = tailOf(dir);

    let score = -Math.abs(c.km - target) * 1.0;
    if (!calm) score += tail * 3 * windW;
    if (ask.night) score += c.lit === 'all' ? 2 : -2.5;
    if (c.sidewalk === 'partial') score -= ask.night ? 2.5 : 1.5;
    if (ask.lang !== 'ko') {
      if (dir.to.langs.includes(ask.lang)) score += 1;
      if (dir.from.langs.includes(ask.lang)) score += 0.5;
    }
    // 비: 미끄러운 흙길·돌길은 피하고, 센 바람: 탁 트인 해안도로·옆바람·끊기는 인도를 피해요
    if (W.rain && !c.rainOk) score -= 5;
    if (W.strong && c.exposed) score -= W.stop ? 5 : 3;
    if (W.strong && tail < 0.3) score -= 2;
    if (W.strong && c.sidewalk === 'partial') score -= 1.5;

    // 예상 시간: 체력별 페이스 + 오르막 10m당 30초, 센 뒷바람이면 조금 빨라요
    let pace = TARGET_PACE[ask.km] || 6.5;
    if (!calm && tail > 0.5 && ask.windMs >= 4) pace -= 0.15;
    if (W.rain) pace += W.R.rainPaceSlowerMin; // 비 오면 조금 천천히
    const minutes = Math.round(c.km * pace + c.upM / 10 * 0.5);

    return { c, from: dir.from, to: dir.to, pts: dir.pts, run, tail, score, minutes };
  });

  scored.sort((a, b) => b.score - a.score || Math.abs(a.c.km - target) - Math.abs(b.c.km - target));
  return scored.slice(0, 3);
}

// ── 이유와 안내 문장 ───────────────────────────────────
export function reasons(r, ask) {
  const out = [];
  const wk = windName(ask.windFrom, 'ko');
  if (ask.windMs < 2) out.push({ ok: true, t: '바람이 약해서 어느 쪽으로 달려도 괜찮아요' });
  else if (r.tail >= 0.7) out.push(weatherState(ask).strong
    ? { ok: false, t: `${wk} ${ask.windMs}m/s가 등 뒤에서 세게 불어요. 속도가 붙지 않게 조절해요` }
    : { ok: true, t: `${wk} ${ask.windMs}m/s가 등을 밀어 줘요 (뒷바람)` });
  else if (r.tail >= 0.3) out.push({ ok: true, t: `${wk}이 비스듬히 뒤에서 불어요` });
  else out.push({ ok: false, t: `${wk}이 옆에서 불어요. 바람이 약한 날 더 좋아요` });

  const W = weatherState(ask), target = targetKm(ask);
  if (target !== ask.km) out.push({ ok: true, t: `${W.rain ? '비' : '센 바람'} 때문에 한 단계 짧은 ${target}km 기준으로 골랐어요` });
  const diff = r.c.km - target;
  out.push({ ok: Math.abs(diff) <= 1.5, t: Math.abs(diff) <= 1.5 ? `${target === ask.km ? '원하는' : '줄인'} ${target}km에 가까운 ${r.c.km}km예요` : `${target === ask.km ? '원하는' : '줄인'} ${target}km보다 ${diff > 0 ? '길어요' : '짧아요'} (${r.c.km}km)` });
  const safer = (W.rain && r.c.rainOk) || (W.strong && !r.c.exposed);
  if (target !== ask.km && diff > 1.5 && safer) out.push({ ok: true, t: `이 동네에서 ${W.rain ? '비 와도 미끄럽지 않은' : '바람을 덜 받는'} 길은 이 코스가 가장 짧아요` });
  if (W.rain) out.push(r.c.rainOk ? { ok: true, t: '포장된 인도·산책로라 비 와도 덜 미끄러워요' } : { ok: false, t: r.c.rainNote ? r.c.rainNote.ko : '비 오면 미끄러운 구간이 있어요' });
  if (W.strong) out.push(r.c.exposed ? { ok: false, t: '탁 트인 해안 길이라 바람을 그대로 받아요' } : { ok: true, t: '건물·숲이 바람을 조금 막아 주는 길이에요' });

  if (ask.night) {
    if (r.c.lit === 'all') out.push({ ok: true, t: Math.abs(diff) > 1.5 && target === ask.km ? '밤이라 거리보다 가로등이 이어지는 밝은 길을 먼저 골랐어요' : '전 구간 가로등이 있어 밤에도 밝아요' });
    else out.push({ ok: false, t: r.c.dark ? r.c.dark.ko : '가로등이 없는 구간이 있어요' });
  } else if (r.c.sidewalk === 'partial' && r.c.dark) {
    out.push({ ok: false, t: r.c.dark.ko });
  }
  if (ask.night && r.c.sidewalk === 'partial' && r.c.lit === 'all') out.push({ ok: false, t: '인도가 끊기는 구간이 있어요' });

  if (ask.lang !== 'ko') {
    const L = ask.lang === 'en' ? 'English' : '中文';
    if (r.to.langs.includes(ask.lang)) out.push({ ok: true, t: `도착 스테이션에서 ${L} 안내를 받을 수 있어요` });
    else out.push({ ok: false, t: `도착 스테이션은 ${L} 안내가 없어요` });
  }
  return out;
}

// 영어·중국어 안내에서는 이름 뒤에 한국어를 함께 적어요. 현지 표지판·간판과 맞춰 보고, 직원에게 보여 줄 수 있게.
// 예: Yongduam Wind Cafe (용두암 바람카페), 龍頭岩風咖啡（용두암 바람카페）
export const withKo = (obj, L) => L === 'ko' || !obj.ko || obj[L] === obj.ko ? obj[L]
  : L === 'zh' ? `${obj.zh}（${obj.ko}）` : `${obj[L]} (${obj.ko})`;

export function guide(r, ask) {
  const L = ask.lang;
  const from = withKo(r.from.name, L), to = withKo(r.to.name, L), via = withKo(r.c.via, L), dir = dirName(r.run, L);
  const strongTail = ask.windMs >= 2 && r.tail >= 0.3;
  const wind = ask.windMs < 2
    ? { ko: '바람이 약한 날이에요.', en: 'The wind is light today.', zh: '今天風很小。' }[L]
    : strongTail
      ? { ko: `${windName(ask.windFrom, L)}이 등을 밀어 줘요.`, en: `The ${windName(ask.windFrom, L)} is at your back.`, zh: `${windName(ask.windFrom, L)}在背後推著你。` }[L]
      : { ko: `${windName(ask.windFrom, L)}이 옆에서 불어요.`, en: `The ${windName(ask.windFrom, L)} blows from the side.`, zh: `${windName(ask.windFrom, L)}從側面吹來。` }[L];
  const W = weatherState(ask);
  const weatherLine = [
    W.rain ? (r.c.rainOk ? { ko: '비가 오면 길이 젖으니 천천히 달려요.', en: 'Paths may be wet, so take it easy.', zh: '下雨路面會濕，請慢慢跑。' }[L] : (r.c.rainNote ? r.c.rainNote[L] : '') + { ko: '.', en: '.', zh: '。' }[L]) : '',
    W.stop ? { ko: '바람이 아주 세요. 무리하지 말고 언제든 멈춰요.', en: 'The wind is very strong. Stop any time you need to.', zh: '風非常大，不要勉強，隨時可以停下來。' }[L]
      : W.strong && r.c.exposed ? { ko: '탁 트인 구간에서는 바람이 세요.', en: 'Expect strong gusts on open stretches.', zh: '開闊路段風很大。' }[L] : ''
  ].filter(Boolean).join(L === 'zh' ? '' : ' ');
  const night = !ask.night ? '' : r.c.lit === 'all'
    ? { ko: '전 구간 가로등이 있어요.', en: 'Streetlights the whole way.', zh: '全程有路燈。' }[L]
    : (r.c.dark ? r.c.dark[L] : '') + { ko: '.', en: '.', zh: '。' }[L];
  const body = {
    ko: `${from}에 짐을 맡기고 ${dir}쪽으로 ${r.c.km}km 달려요. 가는 길: ${via}. 도착하면 ${to}에서 샤워해요.`,
    en: `Leave your bag at ${from} and run ${dir} for ${r.c.km} km past ${via}. Shower at ${to}.`,
    zh: `把行李寄存在${from}，向${dir}跑${r.c.km}公里，經過${via}，在${to}洗澡。`
  }[L];
  // 중국어는 문장 사이를 띄우지 않아요 (한국어 이름 안의 띄어쓰기는 그대로)
  return [body, wind, night, weatherLine].filter(Boolean).join(L === 'zh' ? '' : ' ');
}

// ── 지도 ──────────────────────────────────────────────
function mapSvg(area, stations, r, ask) {
  const coast = area.coast;
  const endX = Number(coast.trim().split(/[\s,]+/).slice(-2)[0]);
  const top = area.sea !== 'south';
  const close = top ? (endX > 170 ? 'L340 0 L0 0 Z' : 'L0 0 L340 0 Z') : (endX > 170 ? 'L340 200 L0 200 Z' : 'L0 200 L340 200 Z');
  const pts = [r.from, ...r.pts.map(([x, y]) => ({ x, y })), r.to];
  const line = pts.map(p => `${p.x},${p.y}`).join(' ');
  const toward = (ask.windFrom + 180) % 360;
  const arrowY = top ? 34 : 164; // 바람 화살표는 바다 위에 그려 이름과 겹치지 않게
  const arrows = ask.windMs < 2 ? '' : [110, 200, 290].map((x, i) =>
    `<g transform="translate(${x} ${arrowY + (i % 2 ? 14 : 0)}) rotate(${toward - 90})"><path d="M-16 0 H16 M9 -6 L16 0 L9 6" /></g>`).join('');
  const L = ask.lang;
  // 출발 이름표를 먼저 달고, 도착 이름표는 출발 이름표와 겹치지 않을 때까지 바깥쪽(바다 반대쪽)으로 밀어요.
  // 영어·중국어일 때는 이름 아래에 한국어 이름을 작게 한 줄 더 적어요.
  const two = L !== 'ko';
  const textW = (t, size) => [...t].reduce((w, ch) => w + (/[\u0000-\u024f]/.test(ch) ? size * 0.58 : size), 0);
  const placed = [];
  const label = (s, cls) => {
    const anchor = s.x < 90 ? 'start' : s.x > 250 ? 'end' : 'middle';
    const x = anchor === 'start' ? Math.max(4, s.x - 10) : anchor === 'end' ? Math.min(336, s.x + 10) : s.x;
    const w = Math.max(textW(s.name[L], 12), two ? textW(s.name.ko, 10) : 0);
    const x1 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
    const h = two ? 24 : 12; // 첫 줄 위 10px ~ 마지막 줄 아래 2px
    let y = top ? s.y + 22 : s.y - 14 - (two ? 12 : 0);
    const boxAt = yy => ({ x1, x2: x1 + w, y1: yy - 12, y2: yy - 8 + h }); // 위아래 2px씩 띄워요
    const hit = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
    while (placed.some(b => hit(boxAt(y), b))) y += top ? 4 : -4;
    placed.push(boxAt(y));
    return `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${esc(s.name[L])}${two ? `<tspan x="${x}" dy="12" class="rt-ko">${esc(s.name.ko)}</tspan>` : ''}</text>`;
  };
  return `<svg viewBox="0 0 340 200" role="img" aria-label="코스 지도: ${esc(r.from.name.ko)}에서 ${esc(r.to.name.ko)}까지 ${dirName(r.run, 'ko')}쪽으로 ${r.c.km}km">
    <rect width="340" height="200" fill="#2b4a3a"/>
    <path d="${coast} ${close}" fill="#1d3a48"/>
    <path d="${coast}" fill="none" stroke="#5f7d6c" stroke-width="2"/>
    <g class="rt-wind">${arrows}</g>
    ${stations.filter(s => s.area === area.id && s !== r.from && s !== r.to).map(s => `<circle cx="${s.x}" cy="${s.y}" r="4" fill="#9fb3b9"/>`).join('')}
    <polyline points="${line}" fill="none" stroke="#f2a57e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${r.from.x}" cy="${r.from.y}" r="8" fill="#fff"/><circle cx="${r.from.x}" cy="${r.from.y}" r="3.5" fill="#17252b"/>
    <circle cx="${r.to.x}" cy="${r.to.y}" r="8" fill="#f2a57e"/><circle cx="${r.to.x}" cy="${r.to.y}" r="3.5" fill="#17252b"/>
    ${label(r.from, 'rt-lbl')}${label(r.to, 'rt-lbl end')}
    <text x="10" y="${top ? 16 : 192}" class="rt-sea">${top ? '바다 · 위쪽이 북쪽' : '위쪽이 북쪽 · 바다는 아래'} · 예시 지도</text>
  </svg>`;
}

// ── 화면 ──────────────────────────────────────────────
function chipRow(key, label, values, current) {
  return `<div class="row" role="group" aria-label="${label}"><b>${label}</b>` +
    values.map(([v, text]) => `<button class="fchip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${String(current) === String(v)}">${esc(text)}</button>`).join('') +
    '</div>';
}

function init({ areas, stations }, courses, weather, rules) {
  const todayFrom = weather ? windFromDeg(weather.windDir) : 270;
  const todayMs = weather ? weather.windMs : 5;
  const todayRain = weather ? weather.rainChance >= rules.rainChance : false;
  const ask = { area: areas[0].id, km: 4, night: true, lang: 'ko', wind: 'today', windFrom: todayFrom, windMs: todayMs, sky: 'today', rain: todayRain, rules };
  let selected = 0;

  const WIND_OPTS = [['today', `오늘 (${windName(todayFrom, 'ko')} ${todayMs}m/s)`], ['315', '북서풍'], ['45', '북동풍'], ['90', '동풍'], ['180', '남풍'], ['calm', '바람 약함'],
    ['strong', `💨 센 바람 ${rules.windStrong + 2}m/s`], ['storm', `🌪️ 강풍 ${rules.windStop + 1}m/s`]];
  const SKY_OPTS = [['today', weather ? `오늘 예보 (${weather.sky} · 비 ${weather.rainChance}%)` : '오늘 예보'], ['rain', '☂️ 비 와요'], ['dry', '☀️ 비 안 와요']];

  function drawForm() {
    $('rtForm').innerHTML =
      chipRow('area', '동네', areas.map(a => [a.id, a.name.ko]), ask.area) +
      chipRow('km', '거리', LEVELS.map(([km, name]) => [km, `${name} ${km}km`]), ask.km) +
      chipRow('night', '시간대', [[false, '☀️ 낮'], [true, '🌙 해 진 뒤']], ask.night) +
      chipRow('lang', '안내 언어', [['ko', '한국어'], ['en', 'English'], ['zh', '中文']], ask.lang) +
      chipRow('sky', '날씨', SKY_OPTS, ask.sky) +
      chipRow('wind', '바람', WIND_OPTS, ask.wind);
  }

  $('rtForm').addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (k === 'km') ask.km = Number(v);
    else if (k === 'night') ask.night = v === 'true';
    else if (k === 'wind') {
      ask.wind = v;
      if (v === 'today') { ask.windFrom = todayFrom; ask.windMs = todayMs; }
      else if (v === 'calm') { ask.windFrom = todayFrom; ask.windMs = 1; }
      else if (v === 'strong') { ask.windFrom = todayFrom; ask.windMs = rules.windStrong + 2; }
      else if (v === 'storm') { ask.windFrom = todayFrom; ask.windMs = rules.windStop + 1; }
      else { ask.windFrom = Number(v); ask.windMs = 6; }
    } else if (k === 'sky') {
      ask.sky = v; ask.rain = v === 'rain' || (v === 'today' && todayRain);
    } else ask[k] = v;
    selected = 0;
    drawForm(); kit.run();
  });

  $('rtResult').addEventListener('click', e => {
    const b = e.target.closest('[data-pick]'); if (!b) return;
    selected = Number(b.dataset.pick);
    kit.run({ quiet: true });
    $('rtMap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  function drawResult() {
    const area = areas.find(a => a.id === ask.area);
    const list = findRoutes(stations, courses, ask);
    last = { list, r: null };
    if (!list.length) {
      $('rtMap').innerHTML = '';
      $('rtResult').innerHTML = emptyHtml({
        title: '이 조건에 맞는 편도 코스가 없어요',
        why: `${area.name.ko}에서 ${ask.night ? '해 진 뒤에' : '낮에'} 달릴 수 있는 출발·도착 스테이션 짝을 찾지 못했어요.`,
        tips: ['시간대를 낮으로 바꿔 보세요 (밤에는 가로등 있는 길만 골라요)', '다른 동네를 골라 보세요', '거리를 한 단계 줄이거나 늘려 보세요']
      });
      return;
    }
    const r = list[Math.min(selected, list.length - 1)];
    last.r = r;
    const L = ask.lang;
    const langLabel = { ko: '한국어 안내', en: 'English guide', zh: '中文說明' }[L];

    const W = weatherState(ask);
    const alert = W.stop
      ? `<p class="rt-alert">🌪️ 바람이 ${ask.windMs}m/s로 아주 세요(${rules.windStop}m/s 이상). 해안 달리기는 권하지 않아요. 다른 날로 미루거나, 꼭 달린다면 아래의 짧고 바람을 덜 받는 코스를 천천히 달려요. 런 패스로 샤워와 짐 보관만 써도 돼요.</p><button class="btn ghost" data-activity="${ask.area}|storm">🌦️ 달리기 대신 할 일 보기</button>`
      : W.rain || W.strong
        ? `<p class="rt-alert soft">${W.rain ? '☂️ 비 예보라 미끄럽지 않은 길을' : ''}${W.rain && W.strong ? ', ' : ''}${W.strong ? `💨 바람이 ${ask.windMs}m/s로 세서 탁 트이지 않은 길을` : ''} 먼저 골랐어요. 거리는 한 단계 짧게 잡았어요.</p><button class="btn ghost" data-activity="${ask.area}|${W.rain ? 'rain' : 'strong'}">🌦️ 날씨에 맞는 다른 할 일 보기</button>`
        : '';
    $('rtMap').innerHTML = mapSvg(area, stations, r, ask);
    $('rtResult').innerHTML = `${alert}
      <div class="rt-main">
        <p class="label">${esc(windName(ask.windFrom, 'ko'))} ${ask.windMs}m/s · ${ask.windMs < 2 ? '바람 약함' : '바람을 등지고 ' + dirName(r.run, 'ko') + '쪽으로'} · ${ask.night ? '해 진 뒤' : '낮'}${W.rain ? ' · ☂️ 비' : ''}</p>
        <h3 class="rt-title">${esc(r.from.name.ko)} → ${esc(r.to.name.ko)}</h3>
        ${favBtn('course', r.c.id, '이 코스')}
        <div class="rt-stats">
          <div><b>${r.c.km}km</b><small>거리</small></div>
          <div><b>${r.minutes}분</b><small>예상 시간</small></div>
          <div><b>${r.c.upM}m</b><small>오르막</small></div>
          <div><b>${r.c.toilets}곳</b><small>화장실</small></div>
        </div>
        <ul class="rt-why">${reasons(r, ask).map(x => `<li class="${x.ok ? 'ok' : 'warn'}">${esc(x.t)}</li>`).join('')}</ul>
        <div class="rt-guide" lang="${L === 'zh' ? 'zh-Hant' : L}"><b>${langLabel}</b><p>${esc(guide(r, ask))}</p></div>
        <div class="rt-stations">
          <div><span class="chip green">출발 · 짐 맡기기</span><strong>${r.from.icon} ${esc(r.from.name.ko)}</strong><small>${esc(r.from.type)} · ${esc(r.from.hours)} · 사물함 ${r.from.lockers}</small>${favBtn('station', r.from.id, r.from.name.ko)}</div>
          <div><span class="chip">도착 · 샤워</span><strong>${r.to.icon} ${esc(r.to.name.ko)}</strong><small>${esc(r.to.type)} · ${esc(r.to.hours)} · 샤워 ${r.to.showers}</small>${favBtn('station', r.to.id, r.to.name.ko)}</div>
        </div>
        ${checkHtml(r.c.check, r.to.check)}
        <button class="btn" data-go="ticketBuy">이 코스로 런 패스 예약</button>
        <button class="btn ghost" data-dinner="${esc(r.to.id)}" data-rain="${W.rain}">🍽️ 달린 뒤 ${esc(r.to.name.ko)} 근처 저녁 일정 잇기</button>
        <button class="btn ghost" data-card="${esc(r.c.id)}|${esc(r.from.id)}" data-lang="${L}">🏅 이 코스로 러닝 카드 만들기</button>
      </div>
      ${list.length > 1 ? `<p class="pick-head">다른 코스</p>
      <ol class="picks">${list.map((x, i) => i === Math.min(selected, list.length - 1) ? '' : `
        <li class="pick">
          <span class="rank">${i + 1}</span>
          <div class="grow">
            <strong>${esc(x.from.name.ko)} → ${esc(x.to.name.ko)}</strong>
            <div class="meta">${x.c.km}km · 약 ${x.minutes}분 · ${dirName(x.run, 'ko')}쪽으로 · ${x.c.lit === 'all' ? '가로등 전 구간' : '어두운 구간 있음'}</div>
            <button class="more" data-pick="${i}">이 코스 지도에서 보기 ›</button>
          </div>
        </li>`).join('')}</ol>` : ''}`;
  }

  // 결과 화면 도구: 로딩, 다시 받기(다음 코스), 입력 바꾸기, 친구에게 보낼 글
  const first = { ...ask };
  let last = { list: [], r: null };
  const kit = resultKit({
    box: $('rtResult'), form: $('rtForm'), screen: 'routes', kind: '편도 코스', dim: [$('rtMap')],
    steps: ['바람 방향 읽는 중', '등바람 받는 방향 고르는 중', '출발·도착 스테이션 맞추는 중'],
    draw: drawResult,
    again() {
      const n = last.list.length; if (n < 2) return null;
      selected = (Math.min(selected, n - 1) + 1) % n;
      return selected === 0 ? '처음 추천한 코스로 돌아왔어요.' : `다른 코스를 골랐어요 (${selected + 1}/${n}).`;
    },
    copy() {
      const r = last.r, W = weatherState(ask);
      return shareText('편도 코스', [
        `📍 ${r.from.name.ko} → ${r.to.name.ko}`,
        `${r.c.km}km · 약 ${r.minutes}분 · 오르막 ${r.c.upM}m · ${ask.night ? '해 진 뒤' : '낮'}`,
        ask.windMs < 2 ? '바람이 약한 날이에요' : `${windName(ask.windFrom, 'ko')} ${ask.windMs}m/s, 바람을 등지고 ${dirName(r.run, 'ko')}쪽으로 달려요`,
        W.rain ? '☂️ 비 예보라 미끄럽지 않은 길로 골랐어요' : '',
        `🎒 출발: ${r.from.name.ko}에 짐 맡기기 (${r.from.hours})`,
        `🚿 도착: ${r.to.name.ko}에서 샤워 (${r.to.hours})`,
        '같이 달릴래?'
      ], 'routes');
    },
    reset() { Object.assign(ask, first); selected = 0; drawForm(); }
  });

  if (weather) $('rtWeather').innerHTML = `오늘 날씨(예시) · <b>${esc(weather.sky)}</b> · 비 올 확률 ${weather.rainChance}% · ${esc(weather.windDir)} ${weather.windMs}m/s · ${weather.tempC}℃`;
  drawForm(); kit.run({ quiet: true });
}

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

Promise.all([getJSON('data/stations.json'), getJSON('data/courses.json'), getJSON('data/weather.json').catch(() => null), getJSON('data/weather_rules.json').catch(() => DEFAULT_RULES)])
  .then(([st, co, w, rules]) => init(st, co.courses, w, rules))
  .catch(() => {
    $('rtResult').innerHTML = '<p class="ores-empty">코스 정보를 불러오지 못했어요. 파일을 바로 열었다면 웹 서버(GitHub Pages나 python -m http.server)로 열어 주세요.</p>';
  });
