// 날씨·동행별 활동 바꾸기: 동네, 누구와(아이 나이·유모차), 그날 날씨, 계절, 나설 때, 쓸 시간, 하고 싶은 것을 고르면
// 맞는 활동 1~3개와 "스테이션에 짐 맡기기 → 활동 → 샤워 → 점심·카페·저녁(끝나는 시각에 맞춰)" 시간표, 빌릴 장비와 금액을 보여 줘요.
// 비·강풍이면 하고 싶던 활동을 날씨에 맞는 것으로 바꾸고, 왜 바꿨는지 알려 줘요.
// 데이터: data/activities.json, data/oreums.json, data/courses.json, data/stations.json, data/pass.json, data/weather.json, data/weather_rules.json

import { heading, windFromDeg, weatherState, DEFAULT_RULES } from './routes.js';
import { picture as drawPicture } from './picture.js';
import { resultKit, emptyHtml, shareText, checkHtml } from './result-kit.js';
import { favBtn } from './fav.js';
// 활동 그림: 있으면 AI 표시를 붙이고, 없거나 못 불러오면 프로젝트 색 기본 그림(rules.defaultImage)을 보여 줘요
const picture = (a, R, big) => drawPicture(a, big, { defaultImage: R.defaultImage, label: R.aiImageLabel });

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const dur = m => `${Math.floor(m / 60) ? `${Math.floor(m / 60)}시간 ` : ''}${m % 60 ? `${m % 60}분` : ''}`.trim();
const won = n => n.toLocaleString('ko-KR') + '원';
const hm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
// 씻고 나서 할 일: 끝나는 시각에 맞춰요 (11시 전 다음 일정, 14시 반 전 점심, 17시 전 카페·간식, 그 뒤 저녁)
const afterShower = t => t < 11 * 60 ? { icon: '🧭', row: '다음 일정으로', say: '다음 일정으로 가요' }
  : t < 14.5 * 60 ? { icon: '🍽️', row: '점심 먹으러 가기', say: '점심 먹으러 가요' }
  : t < 17 * 60 ? { icon: '☕', row: '카페·간식', say: '카페에서 쉬어요' }
  : { icon: '🍽️', row: '저녁 먹으러 가기', say: '저녁 먹으러 가요' };
const KIND = { run: '달리기', walk: '걷기', oreum: '오름', sea: '바다', indoor: '실내' };
const WANT_OF = { run: 'run', walk: 'walk', oreum: 'walk', sea: 'sea' }; // "걷기·오름"은 걷기와 오름 둘 다
const WANT_NAME = { run: '달리기', walk: '걷기·오름', sea: '바다 물놀이' };

// ── 후보 만들기 ───────────────────────────────────────
function candidates(D, ask) {
  const { A, oreums, courses, st } = D;
  const out = A.activities.filter(a => a.area === ask.area).map(a => ({ ...a }));
  for (const n of A.oreumNear[ask.area] || []) {
    const o = oreums.find(x => x.id === n.id); if (!o) continue;
    out.push({
      id: 'oreum-' + o.id, area: ask.area, kind: 'oreum', icon: '⛰️', name: o.name, station: n.station,
      moveMin: n.moveMin, move: n.move, minutes: o.climbMinutes * 2, km: null,
      stroller: o.strollerOk, slope: `난이도 ${o.difficulty}, 오르는 데 ${o.climbMinutes}분`,
      rainOk: o.rainyDayOk, rainNote: o.rainyNote, exposed: true, kidMinAge: o.difficulty === '어려움' ? 8 : 0,
      image: n.image, gear: [], intro: o.intro, check: o.check, companions: o.companions, difficulty: o.difficulty, oreumId: o.id
    });
  }
  // 달리기는 그 동네 편도 코스에서: 바람을 더 등지는 쪽으로 달려요
  const toward = (windFromDeg(D.windDir) + 180) % 360;
  for (const c of courses.filter(x => x.area === ask.area)) {
    const t = (p, q) => Math.cos((heading(p, q) - toward) * Math.PI / 180);
    const [from, to] = t(st[c.a], st[c.b]) >= t(st[c.b], st[c.a]) ? [st[c.a], st[c.b]] : [st[c.b], st[c.a]];
    out.push({
      id: 'run-' + c.id, area: ask.area, kind: 'run', icon: '🏃', name: `${from.name.ko} → ${to.name.ko} 편도 달리기`,
      from: from.id, station: to.id, moveMin: 0, minutes: 0, km: c.km, stroller: false,
      slope: c.upM > 20 ? `오르막 ${c.upM}m` : '거의 평지', rainOk: c.rainOk, exposed: c.exposed, kidMinAge: 8,
      gear: ['shoes'], check: c.check, intro: `${c.via.ko}을(를) 지나 바람을 등지고 달려요.`, course: c,
      image: A.rules.runImage // 편도 코스는 그림이 따로 없어 달리기 기본 그림을 써요
    });
  }
  return out;
}

// ── 활동 하나 따져 보기 ───────────────────────────────
function evaluate(a, D, ask, W) {
  const R = D.A.rules, kid = ask.who === 'family' ? ask.kid : 'none';
  const kidAge = { none: 99, '0-3': 0, '4-7': 4, '8-12': 8 }[kid];
  const why = [], warn = [];
  let score = 0;
  const x = { ...a };
  const no = reason => ({ ...x, out: reason });

  // 계절: 물놀이 철이 아니면 모래놀이·산책으로 바꿔요
  if (a.kind === 'sea' && !R.swimMonths.includes(ask.month)) {
    if (!a.offSeason) return no('물놀이 철(6~9월)이 아니에요');
    Object.assign(x, a.offSeason, { gear: a.gear.filter(g => g === 'sandToys'), off: true });
    warn.push(`물놀이는 6~9월이에요. 지금(${ask.month}월)은 ${x.name.replace(/^.+? /, '')}만 해요`);
    score -= 2;
  }

  // 날씨
  const outdoor = a.kind !== 'indoor';
  if (W.stop && outdoor && (a.kind !== 'walk' || a.exposed)) return no(a.kind === 'run' ? '강풍이라 달리기를 권하지 않아요' : '강풍이라 바깥 활동은 쉬어요');
  if (a.stormStop && W.stop) return no('강풍이라 바깥 길은 쉬어요');
  if (W.rain && !a.rainOk) return no(a.kind === 'sea' ? '비 오는 날엔 물놀이를 하지 않아요' : `비 오면 미끄러워요 (${a.slope})`);
  if (W.strong && a.kind === 'sea') return no('바람이 세서 물결이 높아요');
  if (W.strong && a.exposed) { score -= 3; warn.push('바람을 그대로 받는 길이에요. 모자와 겉옷을 챙겨요'); }
  if (W.stop && outdoor) warn.push('바람이 아주 센 날이라 짧게 걷고 바로 돌아와요');
  if (W.rain && outdoor) { why.push(a.rainNote || '비가 와도 걸을 만한 길이에요'); score += 1; }
  if ((W.rain || W.stop) && !outdoor) { score += 5; why.push('지붕 아래라 비·바람과 상관없어요'); }

  // 동행: 아이 나이와 유모차
  if (a.kind === 'run') {
    if (ask.who === 'family' && (kid !== '8-12' || ask.stroller)) return no('아이 걸음으로 달리기 코스는 어려워요');
    if (kid === '8-12' && a.km > R.kidRunMaxKm['8-12']) return no(`아이와 달리기는 ${R.kidRunMaxKm['8-12']}km까지 권해요 (${a.km}km)`);
  } else if (kidAge < a.kidMinAge) return no(`${a.kidMinAge}살부터 권해요`);
  if (ask.who === 'family' && a.kind === 'oreum' && kid === '4-7' && a.difficulty === '어려움') return no('어린아이에겐 가파른 오름이에요');
  if (ask.stroller) {
    if (a.stroller === false) return no(`유모차로 못 가요 (${a.slope})`);
    if (a.stroller === 'partial') { score -= 1; warn.push(`일부 구간은 유모차를 들거나 돌아가야 해요 (${a.slope})`); }
    else { score += 1; why.push('유모차로 끝까지 갈 수 있어요'); }
  }
  if (a.kind === 'walk' && kid !== 'none' && a.km > R.kidMaxWalkKm[kid]) return no(`아이 걸음엔 길어요 (${a.km}km)`);
  if (a.companions) {
    const who = { solo: ['혼자'], pair: ['커플', '친구'], family: ['가족'] }[ask.who];
    if (a.companions.some(c => who.includes(c))) { score += 2; why.push(`${who.join('·')} 여행에 잘 어울리는 오름이에요`); }
    else score -= 2;
  }

  // 걸리는 시간 (아이 걸음 기준)
  if (a.kind === 'run') {
    const pace = R.runMinPerKm + (W.rain ? R.rainRunSlowerMin : 0);
    x.minutes = Math.round(a.km * pace * (kid === '8-12' ? R.kidPace['8-12'] : 1));
    if (kid === '8-12') why.push(`아이 걸음에 맞춰 1km ${Math.round(pace * R.kidPace['8-12'])}분 정도로 천천히 잡았어요`);
  } else if (a.kind === 'walk') x.minutes = Math.round(x.minutes * (R.kidPace[kid] || 1));
  else if (a.kind === 'oreum') x.minutes = Math.round(x.minutes * (R.oreumKidPace[kid] || 1));
  x.baseMinutes = a.kind === 'walk' || a.kind === 'oreum' ? (a.kind === 'oreum' ? a.minutes : x.minutes / (R.kidPace[kid] || 1)) : null;

  // 시간표: 짐 맡기기 5분 → (이동) → 활동 → (돌아오기) → 샤워
  const s = D.st[a.station];
  const start = ask.start * 60;
  const rows = [];
  let t = start;
  const from = a.kind === 'run' ? D.st[a.from] : s;
  rows.push([t, '🎒', `${from.name.ko}에 짐 맡기기`, a.kind === 'run' ? '도착 스테이션으로 짐을 옮겨 둬요 (짐 이동)' : '갈아입고 가볍게 나서요']); t += 5;
  const moveTxt = a.move === 'taxi' ? '택시' : '걸어서';
  if (a.moveMin) { rows.push([t, a.move === 'taxi' ? '🚕' : '🚶', `${moveTxt} ${a.moveMin}분`, `${x.name}까지`]); t += a.moveMin; }
  const actSub = [x.km ? `${x.km}km` : '', `${x.minutes}분`, kid !== 'none' && x.baseMinutes && x.minutes !== Math.round(x.baseMinutes) ? `아이 걸음 기준 (어른만이면 ${Math.round(x.baseMinutes)}분)` : ''].filter(Boolean).join(' · ');
  if (a.open) { // 관람시간이 있는 곳은 그 안에 둘러볼 수 있을 때만 골라요
    const [o, c] = a.open.split('~').map(toMin);
    if (t < o || t + x.minutes > c) return no(`관람시간(${a.open}) 안에 둘러보기 어려워요`);
  }
  rows.push([t, a.icon, x.name, actSub]); t += x.minutes;
  if (a.moveMin) { rows.push([t, a.move === 'taxi' ? '🚕' : '🚶', `${s.name.ko}로 돌아오기`, `${moveTxt} ${a.moveMin}분`]); t += a.moveMin; }
  const fam = ask.who === 'family' && D.A.stations[s.id]?.familyShower;
  const close = toMin(s.hours.split('~')[1]);
  if (t + R.showerMin > close) return no(`${s.name.ko}가 ${s.hours.split('~')[1]}에 닫아 씻을 시간이 없어요`);
  rows.push([t, '🚿', fam ? `${s.name.ko} 가족 샤워실` : `${s.name.ko}에서 샤워`, `${R.showerMin}분${fam ? ' · 한 칸에 온 가족이 함께' : ''}`]); t += R.showerMin;
  const next = afterShower(t);
  rows.push([t, next.icon, next.row, `${s.name.ko} 근처`]);
  x.rows = rows; x.total = t - start;
  const budget = ask.hours * 60;
  if (x.total > budget) return no(`${dur(x.total)} 걸려 쓸 시간(${dur(budget)})을 넘어요`);
  const fill = x.total / budget;
  if (fill >= 0.5) score += 2; else if (fill < 0.35) { score -= 2; }
  if (a.move === 'taxi' && a.moveMin > 20) { score -= 1; warn.push(`택시로 ${a.moveMin}분 가야 해요`); }

  // 가족 샤워실
  if (ask.who === 'family') {
    if (fam) { score += 2; why.push(`${s.name.ko}에 가족 샤워실이 있어 아이와 함께 씻어요`); }
    else { score -= 1; warn.push(`${s.name.ko}엔 가족 샤워실이 없어 따로 씻어요`); }
  }

  // 하고 싶은 것
  const wantKey = WANT_OF[a.kind];
  if (wantKey && ask.wants.includes(wantKey)) { score += 6; if (a.kind === 'sea' && !x.off) score += 3; }
  else if (a.kind !== 'indoor') score -= 2;

  // 장비와 금액
  const P = D.A.prices, party = R.party[ask.who], people = party.adults + party.kids;
  const has = D.A.stations[s.id]?.gear || [];
  const gearWant = [...x.gear, ...(W.rain && outdoor ? ['poncho'] : [])];
  const cost = [];
  const missing = [];
  for (const g of gearWant) {
    const G = P.gear[g], n = G.per === 'kid' ? party.kids : G.per === 'adult' ? party.adults : people;
    if (!n) continue;
    const at = a.kind === 'run' ? D.A.stations[a.from]?.gear || [] : has;
    if (!at.includes(g)) { missing.push(G.ko); continue; }
    cost.push([`${G.ko} × ${n}`, G.won * n]);
  }
  if (a.kind === 'run') cost.unshift([`${P.runPass.ko} × ${people}`, P.runPass.won * people], [`짐 이동`, D.pass.items.move.won]);
  else if (fam) cost.unshift([`짐 보관 (사물함 1칸)`, D.pass.items.lockerOnly.won], [P.familyShower.ko, P.familyShower.won]);
  else cost.unshift([`${P.runPass.ko} × ${people}`, P.runPass.won * people]);
  if (a.won) cost.push([`${x.name} 요금 × ${people} (확인 필요)`, a.won * people]);
  if (a.move === 'taxi') {
    const T = D.pass.rules.taxi, km = Math.max(0, (a.moveMin - T.baseMin) / T.minPerKm);
    const fare = Math.round((T.baseWon + Math.max(0, km - T.baseKm) * T.wonPerKm) / 100) * 100;
    cost.push([`택시 왕복 (어림)`, fare * 2]);
  }
  x.cost = cost; x.sum = cost.reduce((n, [, w]) => n + w, 0); x.missing = missing;
  x.score = score; x.why = why; x.warn = warn; x.fam = fam;
  return x;
}

export function plan(D, ask) {
  const W = weatherState({ rain: ask.rain, windMs: ask.windMs, rules: D.rules });
  const all = candidates(D, ask).map(a => evaluate(a, D, ask, W));
  const ok = all.filter(a => !a.out).sort((p, q) => q.score - p.score);
  // 세 개를 고를 때 같은 종류가 겹치지 않게 먼저 골라요
  // "다시 받기"면 ask.skip만큼 다음 활동을 맨 앞에 두고 골라요(0이면 점수 순서 그대로)
  const rot = ok.length ? (ask.skip || 0) % ok.length : 0;
  const pool = ok.slice(rot).concat(ok.slice(0, rot));
  const picks = [];
  for (const a of pool) if (picks.length < 3 && !picks.some(p => p.kind === a.kind)) picks.push(a);
  for (const a of pool) if (picks.length < 3 && !picks.includes(a)) picks.push(a);
  const [head, ...rest] = picks;
  if (head) picks.splice(0, picks.length, head, ...rest.sort((p, q) => q.score - p.score));
  // 하고 싶던 것 중 날씨·동행 때문에 못 하게 된 것
  const swapped = ask.wants.filter(w => !ok.some(a => WANT_OF[a.kind] === w));
  // 뺀 활동은 하고 싶다고 고른 종류만 보여 줘요 (고르지 않은 달리기까지 늘어놓지 않게)
  const out = all.filter(a => a.out && (a.kind === 'indoor' || ask.wants.includes(WANT_OF[a.kind])));
  return { W, picks, out, swapped, count: ok.length, ok };
}

// ── 둘이 체력이 다를 때: 나눠 갔다가 같은 스테이션에서 만나기 ──────
// 한 사람은 달리고, 한 사람은 걷거나 오름에 올라요. 두 사람 다 같은 스테이션에서 씻고 만나요.
// 사람마다 혼자 기준(who: solo)으로 따져서 금액이 1인분씩 맞게 나와요.
export function meetUp(D, ask) {
  const solo = { ...ask, who: 'solo', stroller: false };
  const runs = plan(D, { ...solo, wants: ['run'] }).ok.filter(a => a.kind === 'run');
  const walks = plan(D, { ...solo, wants: ['walk'] }).ok.filter(a => a.kind === 'walk' || a.kind === 'oreum');
  const end = a => a.rows[a.rows.length - 1][0];
  let best = null;
  for (const r of runs) for (const w of walks) {
    if (r.station !== w.station) continue;
    const gap = Math.abs(end(r) - end(w));
    const score = r.score + w.score - gap / 15;
    if (!best || score > best.score) best = { run: r, walk: w, score, station: r.station, meetAt: Math.max(end(r), end(w)), gap, early: end(r) < end(w) ? 'run' : 'walk' };
  }
  return best ? { ...best, sum: best.run.sum + best.walk.sum } : null;
}

// ── 결과 그리기 (대화 화면 js/agent.js도 같이 써요) ──────────────
// 고른 활동 하나: 그림, 소개, 시간표, 장비·금액
export function pickHtml(p, D, q, label) {
  const s = D.st[p.station];
  const strollerTxt = p.stroller === true ? '○ 끝까지' : p.stroller === 'partial' ? '△ 일부' : '× 못 가요';
  return `
    <div class="rt-main">
      ${picture(p, D.A.rules, true)}
      <p class="label">${esc(label)} · ${KIND[p.kind]}</p>
      <h3 class="rt-title">${p.icon} ${esc(p.name)}</h3>
      ${p.kind === 'run' ? favBtn('course', p.course.id, p.name) : p.kind === 'oreum' ? favBtn('oreum', p.oreumId, p.name) : favBtn('activity', p.id, p.name)}
      <p class="ac-intro">${esc(p.intro)}</p>
      <div class="rt-stats">
        <div><b>${dur(p.total)}</b><small>샤워까지</small></div>
        <div><b>${p.km ? `${p.km}km` : '–'}</b><small>걷거나 달리는 길</small></div>
        <div><b>${strollerTxt}</b><small>유모차</small></div>
        <div><b>${p.kind === 'indoor' ? '○ 실내' : p.rainOk ? '○ 괜찮아요' : '× 쉬어요'}</b><small>비 오는 날</small></div>
      </div>
      <ul class="rt-why">${p.why.map(t => `<li class="ok">${esc(t)}</li>`).join('')}${p.warn.map(t => `<li class="warn">${esc(t)}</li>`).join('')}</ul>
      <ol class="tl">${p.rows.map(([t, ic, title, sub]) => `
        <li><time>${hm(t)}</time><span class="tl-ic" aria-hidden="true">${ic}</span><div><strong>${esc(title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div></li>`).join('')}
      </ol>
      <div class="tp-cost">
        ${p.cost.map(([k, v]) => `<div><span>${esc(k)}</span><b>${won(v)}</b></div>`).join('')}
        <div class="sum"><span>${{ solo: '혼자', pair: '두 사람', family: '어른 2 · 아이 1', one: '이 사람' }[q.who]} 합계</span><b>${won(p.sum)}</b></div>
      </div>
      ${p.missing.length ? `<p class="pick-weather" style="margin-top:8px">${esc(s.name.ko)}엔 ${esc(p.missing.join(', '))}이(가) 없어요. 챙겨 가요.</p>` : ''}
      ${checkHtml(p.check, s.check)}
      <button class="btn" data-dinner="${esc(p.station)}" data-rain="${q.rain}">🍽️ 씻고 ${esc(s.name.ko)} 근처 저녁 일정 잇기</button>
      ${p.kind === 'run' ? `<button class="btn ghost" data-go="routes">🏃 편도 코스에서 자세히 보기</button>` : ''}
      ${p.kind === 'oreum' ? `<button class="btn ghost" data-go="oreums">⛰️ 다른 오름도 보기</button>` : ''}
      <button class="btn ghost" data-go="pass">🎟️ ${esc(s.name.ko)} 런 패스 고르기</button>
    </div>`;
}

// 나눠 갔다가 만나는 계획 (meetUp 결과)
export function meetHtml(m, D, q) {
  const s = D.st[m.station];
  const one = { ...q, who: 'one' };
  const early = m.gap >= 10 ? `<li class="ok">${m.early === 'run' ? '달리는' : '걷는'} 사람이 ${dur(m.gap)} 먼저 끝나요. 그만큼 늦게 나서거나 스테이션 카페에서 쉬어요</li>` : '';
  return `
    <div class="rt-main">
      <p class="label">나눠 갔다가 만나기 · 두 사람</p>
      <h3 class="rt-title">🤝 ${hm(m.meetAt)} ${esc(s.name.ko)}에서 만나요</h3>
      <ul class="rt-why">
        <li class="ok">한 사람은 ${esc(m.run.name)}, 한 사람은 ${esc(m.walk.name)}</li>
        <li class="ok">둘 다 ${esc(s.name.ko)}에서 씻고 같이 ${afterShower(m.meetAt).say}</li>${early}
      </ul>
      <div class="tp-cost">
        <div><span>🏃 달리는 사람</span><b>${won(m.run.sum)}</b></div>
        <div><span>🚶 걷는 사람</span><b>${won(m.walk.sum)}</b></div>
        <div class="sum"><span>두 사람 합계</span><b>${won(m.sum)}</b></div>
      </div>
    </div>` + pickHtml(m.run, D, one, '🏃 달리는 사람') + pickHtml(m.walk, D, one, '🚶 걷는 사람');
}

// 비·강풍이라 바꾼 이유
export function alertHtml(r, w, R) {
  let alert = '';
  if (r.W.stop) alert = `<p class="rt-alert">🌪️ 바람이 ${w.windMs}m/s로 아주 세요(${R.windStop}m/s 이상). 바다·오름·달리기는 쉬고 지붕 아래 활동으로 바꿨어요.</p>`;
  else if (r.swapped.length) alert = `<p class="rt-alert soft">${r.W.rain ? '☔ 비 예보라 ' : r.W.strong ? '💨 바람이 세서 ' : ''}${r.swapped.map(x => WANT_NAME[x]).join(', ')} 대신 ${r.W.rain || r.W.strong ? '날씨에' : '동행에'} 맞는 활동으로 바꿨어요. 이유는 아래 "이번엔 뺀 활동"에 있어요.</p>`;
  else if (r.W.rain || r.W.strong) alert = `<p class="rt-alert soft">${r.W.rain ? '☔ 비 예보라 젖거나 미끄러운 길을' : '💨 바람이 세서 탁 트인 길을'} 뒤로 미뤘어요.</p>`;
  return alert;
}

// 이번엔 뺀 활동
export function outListHtml(r) {
  if (!r.out.length) return '';
  return `<div class="backup"><b>이번엔 뺀 활동</b><ul class="ac-out">${r.out.slice(0, 6).map(a => `<li>${a.icon} ${esc(a.name)} — ${esc(a.out)}</li>`).join('')}${r.out.length > 6 ? `<li>그 밖에 ${r.out.length - 6}개</li>` : ''}</ul></div>`;
}

// ── 화면 ──────────────────────────────────────────────
function chipRow(key, label, values, current, multi) {
  return `<div class="row" role="group" aria-label="${label}"><b>${label}</b>` +
    values.map(([v, text]) => `<button class="fchip" data-k="${key}" data-v="${esc(v)}"${multi ? ' data-multi="1"' : ''} aria-pressed="${multi ? current.includes(v) : String(current) === String(v)}">${esc(text)}</button>`).join('') +
    '</div>';
}

function init(D) {
  const nowMonth = D.weather?.date ? Number(D.weather.date.slice(5, 7)) : 12;
  const ask = { area: 'aewol', who: 'family', kid: '4-7', stroller: false, sky: 'today', season: 'now', start: 14, hours: 3, wants: ['walk', 'sea'] };
  let pickIdx = 0;

  function weatherOf() {
    const w = D.weather || {}, R = D.rules;
    return {
      today: { rain: (w.rainChance ?? 0) >= R.rainChance, windMs: w.windMs ?? 5 },
      rain: { rain: true, windMs: 5 },
      strong: { rain: false, windMs: 10 },
      storm: { rain: true, windMs: 16 }
    }[ask.sky];
  }

  function drawForm() {
    const w = D.weather;
    $('acForm').innerHTML =
      chipRow('area', '동네', D.areas.map(a => [a.id, a.name.ko]), ask.area) +
      chipRow('who', '누구와', [['solo', '혼자'], ['pair', '커플·친구'], ['family', '아이와 가족']], ask.who) +
      (ask.who === 'family'
        ? chipRow('kid', '아이 나이', [['0-3', '0~3살'], ['4-7', '4~7살'], ['8-12', '8~12살']], ask.kid) +
          chipRow('stroller', '유모차', [[true, '🚼 끌고 가요'], [false, '없어요']], ask.stroller)
        : '') +
      chipRow('sky', '날씨', [['today', `오늘 예보 (${w ? `${w.sky} · ${w.windMs}m/s` : '맑음'})`], ['rain', '☔ 비'], ['strong', '💨 센 바람'], ['storm', '🌪️ 강풍']], ask.sky) +
      chipRow('season', '언제', [['now', `지금 (${nowMonth}월)`], ['summer', '☀️ 여름 (8월)']], ask.season) +
      chipRow('start', '나설 때', [[10, '오전 10시'], [14, '오후 2시'], [16, '오후 4시']], ask.start) +
      chipRow('hours', '쓸 시간', [[1.5, '1시간 반'], [2, '2시간'], [3, '3시간'], [4, '반나절']], ask.hours) +
      chipRow('wants', '하고 싶은 것', [['run', '🏃 달리기'], ['walk', '🚶 걷기·오름'], ['sea', '🏖️ 바다 물놀이']], ask.wants, true);
  }

  $('acForm').addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (b.dataset.multi) {
      ask.wants = ask.wants.includes(v) ? ask.wants.filter(x => x !== v) : [...ask.wants, v];
    } else if (k === 'start' || k === 'hours') ask[k] = Number(v);
    else if (k === 'stroller') ask.stroller = v === 'true';
    else {
      ask[k] = v;
      if (k === 'kid') ask.stroller = v === '0-3';
      if (k === 'who' && v === 'family') ask.stroller = ask.kid === '0-3';
    }
    pickIdx = 0; ask.skip = 0; drawForm(); kit.run();
  });
  $('acResult').addEventListener('click', e => {
    const b = e.target.closest('[data-ac-pick]'); if (!b) return;
    pickIdx = Number(b.dataset.acPick); kit.run({ quiet: true });
    $('acResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function draw() {
    const w = weatherOf();
    const q = { ...ask, rain: w.rain, windMs: w.windMs, month: ask.season === 'summer' ? 8 : nowMonth, stroller: ask.who === 'family' && ask.stroller };
    const r = plan(D, q);
    const R = D.rules;
    last = { r, q, w };
    const alert = alertHtml(r, w, R);
    if (!r.picks.length) {
      $('acResult').innerHTML = alert + emptyHtml({
        title: '오늘 조건에 맞는 활동이 없어요',
        why: `${ask.start}시에 나서서 ${ask.hours}시간 안에 다녀오고 씻을 수 있는 활동을 찾지 못했어요.`,
        tips: ['쓸 시간을 늘려 보세요', '나설 때를 앞당겨 보세요 (문 닫는 시간에 걸린 곳이 있어요)', '하고 싶은 것을 하나 더 골라 보세요'],
        extra: outListHtml(r)
      });
      return;
    }
    const p = r.picks[Math.min(pickIdx, r.picks.length - 1)];
    const main = pickHtml(p, D, q, pickIdx === 0 ? '오늘 이렇게 해 보세요' : '다른 활동');
    const others = r.picks.map((a, i) => [a, i]).filter(([, i]) => i !== Math.min(pickIdx, r.picks.length - 1));
    const list = others.length ? `
      <p class="pick-head">이런 활동도 맞아요</p>
      <ol class="picks">${others.map(([a, i]) => `
        <li class="pick"><span class="rank">${i + 1}</span>${picture(a, D.A.rules, false)}<div class="grow">
          <strong>${a.icon} ${esc(a.name)}</strong>
          <p class="meta">${KIND[a.kind]} · 샤워까지 ${dur(a.total)} · ${esc(D.st[a.station].name.ko)}${a.fam ? ' · 가족 샤워실' : ''} · ${won(a.sum)}</p>
          <p class="intro">${esc(a.intro)}</p>
          <button class="more" data-ac-pick="${i}">이 활동으로 시간표 보기 →</button>
        </div></li>`).join('')}</ol>` : '';
    $('acResult').innerHTML = alert + main + list + outListHtml(r);
  }

  // 다른 화면에서 날씨를 이어 받아 열어요: data-activity="동네|날씨"
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-activity]'); if (!b) return;
    const [area, sky] = b.dataset.activity.split('|');
    if (D.areas.some(a => a.id === area)) ask.area = area;
    if (sky) ask.sky = sky;
    pickIdx = 0; ask.skip = 0; drawForm(); kit.run({ quiet: true });
    location.hash = 'activity';
  });

  // 결과 화면 도구: 로딩, 다시 받기(다음 활동을 맨 앞에), 입력 바꾸기, 친구에게 보낼 글
  const first = { ...ask, wants: [...ask.wants] };
  let last = null;
  const kit = resultKit({
    box: $('acResult'), form: $('acForm'), screen: 'activity', kind: '오늘 할 일',
    steps: ['날씨와 바람 살피는 중', '함께 가는 사람에 맞추는 중', '씻고 다음 일정까지 시간표 짜는 중'],
    draw,
    again() {
      const n = last?.r.count || 0; if (n < 2) return null;
      ask.skip = ((ask.skip || 0) + 1) % n; pickIdx = 0;
      return ask.skip === 0 ? '처음 추천한 활동으로 돌아왔어요.' : `다른 활동을 앞에 두고 다시 골랐어요 (${ask.skip + 1}/${n}).`;
    },
    copy() {
      const { r } = last, p = r.picks[Math.min(pickIdx, r.picks.length - 1)], s = D.st[p.station];
      const who = { solo: '혼자', pair: '둘이', family: '아이랑 같이' }[ask.who];
      return shareText('오늘 할 일', [
        `${p.icon} ${p.name}`,
        p.intro,
        `${who} · ${hm(p.rows[0][0])} 출발 · 샤워까지 ${dur(p.total)} · ${won(p.sum)}`,
        `🚿 씻는 곳: ${s.name.ko}`,
        r.picks.length > 1 ? `다른 후보: ${r.picks.filter(a => a !== p).map(a => a.name).join(', ')}` : '',
        '이거 같이 할래?'
      ], 'activity');
    },
    reset() { Object.assign(ask, first, { wants: [...first.wants], skip: 0 }); pickIdx = 0; drawForm(); }
  });

  drawForm(); kit.run({ quiet: true });
}

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

Promise.all([
  getJSON('data/activities.json'), getJSON('data/oreums.json'), getJSON('data/courses.json'), getJSON('data/stations.json'),
  getJSON('data/pass.json'), getJSON('data/weather.json').catch(() => null), getJSON('data/weather_rules.json').catch(() => DEFAULT_RULES)
]).then(([A, oreums, co, sts, pass, weather, rules]) => {
  init({
    A, oreums, courses: co.courses, areas: sts.areas, st: Object.fromEntries(sts.stations.map(s => [s.id, s])),
    pass, weather, rules, windDir: weather?.windDir ?? '서풍'
  });
}).catch(() => {
  $('acResult').innerHTML = '<p class="ores-empty">활동 정보를 불러오지 못했어요. 파일을 바로 열었다면 웹 서버(GitHub Pages나 python -m http.server)로 열어 주세요.</p>';
});
