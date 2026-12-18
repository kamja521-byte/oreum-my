// 러닝 카드 만들기: 달린 코스, 걸린 시간, 함께 달린 사람, 카드 언어, 모양을 고르면
// 남색 바다 위 주황 경로와 바람 화살표로 카드를 그리고, 한 줄 문구·해시태그와 함께 저장·공유해요.
// 데이터: data/stations.json, data/courses.json, data/weather.json, data/card.json

import { heading, windFromDeg, windName, withKo } from './routes.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const fill = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const paceOf = (min, km) => { const p = min / km, m = Math.floor(p), s = Math.round((p - m) * 60); return s === 60 ? `${m + 1}'00"` : `${m}'${String(s).padStart(2, '0')}"`; };
const FONT = `Pretendard, 'Noto Sans KR', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif`;

// ── 카드 내용 ─────────────────────────────────────────
export function cardContent({ stations, courses, weather, C }, ask) {
  const st = Object.fromEntries(stations.map(s => [s.id, s]));
  const c = courses.find(x => x.id === ask.course);
  const from = st[ask.from], to = st[ask.from === c.a ? c.b : c.a];
  const pts = [from, ...(ask.from === c.a ? c.path : c.path.slice().reverse()).map(([x, y]) => ({ x, y })), to];
  const L = ask.lang;
  const windFrom = windFromDeg(weather?.windDir ?? '서풍'), windMs = weather?.windMs ?? 5;
  const tail = Math.cos((heading(from, to) - (windFrom + 180) % 360) * Math.PI / 180);
  const kind = windMs < 2 ? 'calm' : tail >= 0.7 ? 'tail' : 'side';
  const v = {
    from: withKo(from.name, L), to: withKo(to.name, L), via: withKo(c.via, L),
    km: c.km, min: ask.min, pace: paceOf(ask.min, c.km), wind: windName(windFrom, L)
  };
  const caps = C.captions[L];
  return {
    c, from, to, pts, L, v, kind,
    windFrom, windMs,
    windLine: fill(C.windLine[kind][L], v),
    caption: fill(caps[ask.cap % caps.length], v),
    tags: C.hashtags[L].join(' ')
  };
}

// ── 카드 그림 (SVG) ───────────────────────────────────
export function cardSvg(k, area, ask, C) {
  const P = C.colors, Lb = C.labels[k.L];
  const W = 360, H = ask.shape === 'story' ? 640 : 360;
  const story = H > 360;
  // 제목이 길면(영어 이름 등) 화살표에서 두 줄로 나누고, 그만큼 지도를 줄여요
  const tSize = story ? 22 : 18, tGap = story ? 26 : 21;
  const textW = (t, f) => [...t].reduce((w, ch) => w + (/[\u0000-\u024f]/.test(ch) ? f * 0.62 : f), 0); // 굵은 영문은 글자 높이의 0.62배쯤
  const full = `${k.from.name[k.L]} → ${k.to.name[k.L]}`;
  const titleLines = textW(full, tSize) <= W - 48 ? [full] : [`${k.from.name[k.L]} →`, k.to.name[k.L]];
  const tFont = Math.min(tSize, ...titleLines.map(t => tSize * (W - 48) / textW(t, tSize)));
  const titleY = story ? 100 : 58;
  const koY = titleY + (titleLines.length - 1) * tGap + (story ? 24 : 18);
  const mapTop = (k.L !== 'ko' ? koY : titleY + (titleLines.length - 1) * tGap) + (story ? 26 : 16);
  const mapBottom = story ? 466 : 258;
  const mapH = mapBottom - mapTop;

  // 코스 둘레를 잘라 지도 칸에 꽉 차게 키워요
  const xs = k.pts.map(p => p.x), ys = k.pts.map(p => p.y);
  let x0 = Math.min(...xs) - 34, x1 = Math.max(...xs) + 34, y0 = Math.min(...ys) - 34, y1 = Math.max(...ys) + 34;
  const want = W / mapH; // 지도 칸 가로세로 비율에 맞춰 넓혀요
  if ((x1 - x0) / (y1 - y0) < want) { const d = ((y1 - y0) * want - (x1 - x0)) / 2; x0 -= d; x1 += d; }
  else { const d = ((x1 - x0) / want - (y1 - y0)) / 2; y0 -= d; y1 += d; }
  const s = W / (x1 - x0);
  const tf = `translate(0 ${mapTop}) scale(${s}) translate(${-x0} ${-y0})`;
  const nums = area.coast.trim().split(/[\s,A-Za-z]+/).filter(Boolean).map(Number);
  const endX = nums[nums.length - 2];
  const landDown = area.sea !== 'south';
  const big = 2000; // 잘라 낸 칸 밖까지 땅을 넉넉히 칠해요
  const land = `${area.coast} L${endX > 170 ? big : -big} ${nums[nums.length - 1]} L${endX > 170 ? big : -big} ${landDown ? big : -big} L${endX > 170 ? -big : big} ${landDown ? big : -big} L${endX > 170 ? -big : big} ${nums[1]} Z`;
  const line = k.pts.map(p => `${p.x},${p.y}`).join(' ');
  const r = 6 / s, r2 = 7.5 / s;

  // 바람 화살표는 바다 쪽(지도 칸 위 또는 아래)에 그려요
  const toward = (k.windFrom + 180) % 360;
  const ay = landDown ? mapTop + 26 : mapTop + mapH - 26;
  const arrows = k.kind === 'calm' ? '' : [70, 180, 290].map((x, i) =>
    `<g transform="translate(${x} ${ay + (i % 2 ? 12 : 0)}) rotate(${toward - 90})" opacity=".55"><path d="M-18 0 H18 M10 -7 L18 0 L10 7" stroke="${P.orange}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`).join('');

  const title = `<text x="24" y="${titleY}" font-size="${tFont.toFixed(1)}" font-weight="800" fill="${P.text}">${titleLines.map((t, i) => `<tspan x="24" dy="${i ? tGap : 0}">${esc(t)}</tspan>`).join('')}</text>`;
  const koLine = k.L !== 'ko' ? `<text x="24" y="${koY}" font-size="11" fill="${P.muted}">${esc(k.from.name.ko)} → ${esc(k.to.name.ko)}</text>` : '';
  const windY = mapBottom + (story ? 42 : 24), statY = story ? 562 : 306;
  const stats = [
    [`${ask.min}${k.L === 'en' ? ' min' : k.L === 'zh' ? '分' : '분'}`, Lb.time],
    [k.v.pace, Lb.pace],
    [ask.party === 1 ? Lb.solo : fill(Lb.people, { n: ask.party }), Lb.with]
  ];
  const fs = story ? 1.15 : 1;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">
  <defs><clipPath id="cdClip"><rect x="0" y="${mapTop}" width="${W}" height="${mapH}"/></clipPath></defs>
  <rect width="${W}" height="${H}" fill="${P.navy}"/>
  <text x="24" y="${story ? 60 : 34}" font-size="11" font-weight="800" letter-spacing="2" fill="${P.orange}">${C.brand}</text>
  <text x="${W - 24}" y="${story ? 60 : 34}" font-size="11" text-anchor="end" fill="${P.muted}">${esc(ask.date)} · ${esc(ask.night ? Lb.night : Lb.day)}</text>
  ${title}
  ${koLine}
  <g clip-path="url(#cdClip)">
    <rect x="0" y="${mapTop}" width="${W}" height="${mapH}" fill="${P.navy}"/>
    <g transform="${tf}">
      <path d="${land}" fill="${P.land}" stroke="${P.coast}" stroke-width="${1.2 / s}"/>
      <polyline points="${line}" fill="none" stroke="${P.orange}" stroke-width="${5 / s}" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${k.from.x}" cy="${k.from.y}" r="${r}" fill="${P.text}" stroke="${P.navy}" stroke-width="${2 / s}"/>
      <circle cx="${k.to.x}" cy="${k.to.y}" r="${r2}" fill="${P.orange}" stroke="${P.navy}" stroke-width="${2 / s}"/>
    </g>
    ${arrows}
  </g>
  <text x="24" y="${windY}" font-size="${Math.min(16 * fs, 16 * fs * (W - 48) / textW(k.windLine, 16 * fs)).toFixed(1)}" font-weight="800" fill="${P.orange}">${esc(k.windLine)}</text>
  ${stats.map(([b, l], i) => `<text x="${24 + i * 112}" y="${statY}" font-size="${(story ? 24 : 20)}" font-weight="800" fill="${P.text}">${esc(b)}</text>
  <text x="${24 + i * 112}" y="${statY + 17}" font-size="11" fill="${P.muted}">${esc(l)}</text>`).join('')}
  <line x1="24" x2="${W - 24}" y1="${H - 36}" y2="${H - 36}" stroke="${P.coast}" stroke-width="1"/>
  <text x="24" y="${H - 16}" font-size="11" fill="${P.muted}">${esc(C.tagline[k.L])}</text>
  <text x="${W - 24}" y="${H - 16}" font-size="11" text-anchor="end" fill="${P.orange}">${esc(C.hashtags[k.L][0])}</text>
</svg>`;
}

// SVG → PNG (3배 크기, 1080px 너비)
async function toPng(svg) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = img.width * 3; cv.height = img.height * 3;
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise(res => cv.toBlob(res, 'image/png'));
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: t });
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

// ── 화면 ──────────────────────────────────────────────
function chipRow(key, label, values, current) {
  return `<div class="row" role="group" aria-label="${label}"><b>${label}</b>` +
    values.map(([v, text]) => `<button class="fchip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${String(current) === String(v)}">${esc(text)}</button>`).join('') +
    '</div>';
}
const estimate = c => Math.round(c.km * 6.5 + c.upM / 10 * 0.5);

function init({ areas, stations }, courses, weather, C) {
  const D = { stations, courses, weather, C };
  const today = weather?.date ? weather.date.replaceAll('-', '.') : '';
  const ask = { area: 'jeju-city', course: 'yongduam-dongmun', from: 'yongduam', min: 26, party: 3, lang: 'en', shape: 'square', night: true, cap: 0, date: today };
  const stName = id => stations.find(s => s.id === id).name.ko;
  let last = null;

  function drawForm() {
    const c = courses.find(x => x.id === ask.course);
    const est = estimate(c);
    const mins = [...new Set([est - 4, est - 2, est, est + 3, est + 6, ask.min])].filter(m => m > 5).sort((a, b) => a - b);
    $('cdForm').innerHTML =
      chipRow('area', '동네', areas.map(a => [a.id, a.name.ko]), ask.area) +
      chipRow('course', '코스', courses.filter(x => x.area === ask.area).map(x => [x.id, `${stName(x.a)} ↔ ${stName(x.b)} · ${x.km}km`]), ask.course) +
      chipRow('from', '출발', [[c.a, `${stName(c.a)}에서`], [c.b, `${stName(c.b)}에서`]], ask.from) +
      chipRow('min', '걸린 시간', mins.map(m => [m, `${m}분${m === est ? ' (예상)' : ''}`]), ask.min) +
      chipRow('night', '시간대', [[false, '☀️ 낮'], [true, '🌙 해 진 뒤']], ask.night) +
      chipRow('party', '함께', [[1, '혼자'], [2, '2명'], [3, '3명'], [4, '4명']], ask.party) +
      chipRow('lang', '카드 언어', [['ko', '한국어'], ['en', 'English'], ['zh', '中文']], ask.lang) +
      chipRow('shape', '모양', [['square', '⬛ 정사각형 (피드)'], ['story', '▯ 세로 (스토리)']], ask.shape);
  }

  // 바람을 등지는 쪽을 기본 출발로 골라요
  function windDefault(c) {
    const st = Object.fromEntries(stations.map(s => [s.id, s]));
    const toward = (windFromDeg(weather?.windDir ?? '서풍') + 180) % 360;
    const t = (p, q) => Math.cos((heading(p, q) - toward) * Math.PI / 180);
    return t(st[c.a], st[c.b]) >= t(st[c.b], st[c.a]) ? c.a : c.b;
  }
  function setCourse(id, from) {
    const c = courses.find(x => x.id === id);
    ask.course = id; ask.area = c.area; ask.from = from || windDefault(c); ask.min = estimate(c); ask.cap = 0;
  }

  $('cdForm').addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (k === 'area') setCourse(courses.find(x => x.area === v).id);
    else if (k === 'course') setCourse(v);
    else if (k === 'min' || k === 'party') ask[k] = Number(v);
    else if (k === 'night') ask.night = v === 'true';
    else ask[k] = v;
    drawForm(); draw();
  });

  function status(t) { $('cdStatus').textContent = t; }

  $('cdActions').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !last) return;
    const name = `runstation-jeju-${ask.course}-${ask.shape}.png`;
    const text = `${last.k.caption}\n${last.k.tags}`;
    if (b.id === 'cdNext') { ask.cap++; draw(); return; }
    if (b.id === 'cdCopy') { status(await copyText(text) ? '문구와 해시태그를 복사했어요.' : '복사하지 못했어요. 문구를 길게 눌러 복사해 주세요.'); return; }
    const blob = await toPng(last.svg);
    const save = () => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    if (b.id === 'cdSave') { save(); status('카드 이미지를 저장했어요. 1080px 크기예요.'); return; }
    if (b.id === 'cdShare') {
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], text }); status('공유했어요.'); } catch { status('공유를 닫았어요.'); }
      } else { // 휴대폰이 아니면 바로 공유가 안 될 수 있어요: 이미지를 저장하고 문구를 복사해 둬요
        save(); await copyText(text);
        status('이 브라우저에서는 바로 공유가 안 돼서, 이미지를 저장하고 문구를 복사해 뒀어요. SNS에 이미지를 올리고 문구를 붙여 넣어 주세요.');
      }
    }
  });

  function draw() {
    const k = cardContent(D, ask);
    const area = areas.find(a => a.id === k.c.area);
    const svg = cardSvg(k, area, ask, C);
    last = { k, svg };
    $('cdCard').className = 'cd-card ' + ask.shape;
    $('cdCard').innerHTML = svg;
    $('cdCard').setAttribute('aria-label', `러닝 카드: ${k.from.name.ko}에서 ${k.to.name.ko}까지 ${k.c.km}km, ${ask.min}분`);
    $('cdCaption').innerHTML = `<p lang="${k.L === 'zh' ? 'zh-Hant' : k.L}">${esc(k.caption)}</p><p class="cd-tags">${esc(k.tags)}</p>`;
    status('');
    // 친구가 받는 화면도 같은 카드로 맞춰요
    $('fdTitle').textContent = `${k.from.name.ko} → ${k.to.name.ko} · ${k.c.km}km`;
    $('fdSub').textContent = `${windName(k.windFrom, 'ko')} ${k.kind === 'calm' ? '잔잔한 날' : '등지고'} ${ask.min}분 · ${k.c.via.ko}`;
  }

  // 편도 코스 결과·완주 화면의 "러닝 카드 만들기" 버튼: 그 코스로 열어요
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-card]'); if (!b) return;
    const [id, from] = b.dataset.card.split('|');
    if (!courses.some(x => x.id === id)) return;
    setCourse(id, from); ask.date = today;
    if (b.dataset.lang) ask.lang = b.dataset.lang;
    drawForm(); draw();
    location.hash = 'card';
  });

  // 내 기록(js/account.js)이 써요: 지금 카드를 기록 한 줄로, 저장한 기록을 다시 카드로
  window.currentRun = () => {
    const d = new Date(), two = n => String(n).padStart(2, '0');
    return { course_id: ask.course, from_id: ask.from, km: courses.find(x => x.id === ask.course).km, minutes: ask.min, night: ask.night,
      party: ask.party, lang: ask.lang, shape: ask.shape, ran_on: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` };
  };
  window.openCard = r => {
    if (!courses.some(x => x.id === r.course_id)) return;
    setCourse(r.course_id, r.from_id);
    Object.assign(ask, { min: r.minutes, night: r.night, party: r.party, lang: r.lang, shape: r.shape, date: r.ran_on.replaceAll('-', '.') });
    drawForm(); draw();
    location.hash = 'card';
  };

  drawForm(); draw();
}

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

Promise.all([getJSON('data/stations.json'), getJSON('data/courses.json'), getJSON('data/weather.json').catch(() => null), getJSON('data/card.json')])
  .then(([st, co, w, c]) => init(st, co.courses, w, c))
  .catch(() => {
    $('cdCard').innerHTML = '<p class="ores-empty">카드 정보를 불러오지 못했어요. 파일을 바로 열었다면 웹 서버(GitHub Pages나 python -m http.server)로 열어 주세요.</p>';
  });
