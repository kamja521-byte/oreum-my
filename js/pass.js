// 런 패스 고르기: 숙소, 나서는 시각, 필요한 것, 인원, 안내 언어를 고르면
// 그 시각에 자리가 있는 스테이션과, 필요한 것만 담은 패스 구성·금액을 보여 줘요.
// 데이터: data/stations.json(운영 시간, 샤워·사물함 수, 언어) + data/pass.json(가격, 붐비는 정도, 대여, 숙소)

import { withKo } from './routes.js';
import { resultKit, emptyHtml, shareText } from './result-kit.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const won = n => Math.round(n).toLocaleString('ko-KR') + '원';
const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const LANG_NAME = { en: 'English', zh: '中文' };

export const NEEDS = [
  ['bag', '🎒 가방 보관'], ['carrier', '🧳 캐리어 보관'], ['shower', '🚿 샤워'],
  ['shoes', '👟 러닝화 대여'], ['clothes', '👕 러닝복 대여'], ['move', '🚚 도착 스테이션으로 짐 이동']
];

// ── 계산 ──────────────────────────────────────────────
// 그 시각에 남은 자리: 칸 수 × (1 - 붐비는 정도 × 스테이션 인기)
function freeAt(total, min, info, busy) {
  const b = busy[Math.min(22, Math.max(7, Math.floor(min / 60)))] ?? 0.3;
  return Math.max(0, Math.round(total * (1 - b * info.popularity)));
}

function travel(lodging, s, R) {
  const m = Math.hypot(lodging.x - s.x, lodging.y - s.y) * R.mPerUnit;
  const walk = Math.max(2, Math.ceil(m / R.walkMPerMin));
  if (walk <= R.maxWalkMin) return { mode: 'walk', min: walk, won: 0, km: m / 1000 };
  const km = m / 1000, T = R.taxi;
  return { mode: 'taxi', min: Math.round(T.baseMin + km * T.minPerKm), won: Math.round((T.baseWon + Math.max(0, km - T.baseKm) * T.wonPerKm) / 100) * 100, km };
}

// 필요한 것 → 1인 패스 구성. 짐과 샤워를 함께 쓰면 런 패스가 따로 사는 것보다 싸요.
export function passLines(need, party, P) {
  const I = P.items, store = need.bag || need.carrier || need.move;
  const base = store && need.shower ? 'runPass' : need.shower ? 'showerOnly' : store ? 'lockerOnly' : null;
  const disc = party >= P.groupDiscount.minPeople ? P.groupDiscount.rate : 0;
  const lines = [];
  if (base) lines.push({ key: base, name: I[base].ko, sub: I[base].includes, won: I[base].won * (1 - (P.groupDiscount.appliesTo.includes(base) ? disc : 0)) });
  if (need.carrier) lines.push({ key: 'bigLocker', name: I.bigLocker.ko, sub: I.bigLocker.includes, won: I.bigLocker.won });
  if (need.move) lines.push({ key: 'move', name: I.move.ko, sub: I.move.includes, won: I.move.won });
  if (need.shoes) lines.push({ key: 'shoes', name: I.shoes.ko, sub: I.shoes.includes, won: I.shoes.won });
  if (need.clothes) lines.push({ key: 'clothes', name: I.clothes.ko, sub: I.clothes.includes, won: I.clothes.won });
  const per = lines.reduce((s, l) => s + l.won, 0);
  const saved = base === 'runPass' ? I.lockerOnly.won + I.showerOnly.won - I.runPass.won : 0;
  return { lines, per, disc, saved, base };
}

export function pickStations(stations, P, ask) {
  const R = P.rules, need = ask.need;
  const lodging = P.lodgings.find(l => l.id === ask.lodging);
  const store = need.bag || need.carrier || need.move;
  const ok = [], no = [];
  for (const s of stations.filter(x => x.area === ask.area)) {
    const info = P.stations[s.id];
    const [open, close] = s.hours.split('~').map(toMin);
    const go = travel(lodging, s, R);
    const reach = ask.leave + go.min;
    const at = Math.max(reach, open);
    // 맞지 않는 곳은 이유와 함께 따로 모아요
    const missing = ['shoes', 'clothes'].filter(k => need[k] && !info.rentals.includes(k));
    if (at > close - R.lastEntryBeforeCloseMin) { no.push({ s, why: `${hm(close)}에 닫아서 ${hm(close - R.lastEntryBeforeCloseMin)} 뒤로는 받지 않아요` }); continue; }
    if (missing.length) { no.push({ s, why: `${missing.map(k => P.items[k].ko).join('·')}가 없어요` }); continue; }
    if (need.carrier && !info.bigLockers) { no.push({ s, why: '캐리어가 들어가는 큰 사물함이 없어요' }); continue; }
    if (need.shower && !s.showers) { no.push({ s, why: '샤워실이 없어요' }); continue; }

    const lockers = store ? freeAt(need.carrier ? info.bigLockers : s.lockers, at, info, P.busy) : null;
    // 샤워는 짐을 맡기고 달리고 돌아온 뒤(약 45분 뒤)로 어림해요. 샤워만 쓰면 도착하자마자.
    let showerAt = need.shower ? at + (store ? R.showerAfterMin : 0) : null, showerFree = null, showerDelay = 0;
    if (need.shower) {
      while (showerAt + R.showerMin <= close && (showerFree = freeAt(s.showers, showerAt, info, P.busy)) === 0) { showerAt += 30; showerDelay += 30; }
      if (showerFree === 0) { no.push({ s, why: '샤워 자리가 문 닫을 때까지 꽉 차 있어요' }); continue; }
    }
    const rounds = need.shower ? Math.ceil(ask.party / showerFree) : 1;
    const showerWait = (rounds - 1) * R.showerMin; // 자리가 인원보다 적으면 번갈아 씻어요
    const lockerShort = store ? Math.max(0, ask.party - lockers) : 0;
    if (store && lockers === 0) { no.push({ s, why: `${hm(at)}에는 ${need.carrier ? '큰 ' : ''}사물함이 꽉 차 있어요` }); continue; }
    const langOk = ask.lang === 'ko' || s.langs.includes(ask.lang);

    let score = -go.min * 0.3 - (go.mode === 'taxi' ? 2 : 0) - (at - reach) * 0.1 - showerDelay * 0.15 - showerWait * 0.06 - lockerShort * 4;
    if (ask.lang !== 'ko') score += langOk ? 2 : -3;
    ok.push({ s, info, go, reach, at, wait: at - reach, lockers, lockerShort, showerAt, showerFree, showerDelay, showerWait, langOk, score });
  }
  ok.sort((a, b) => b.score - a.score);
  return { lodging, ok, no };
}

function reasons(v, ask) {
  const out = [];
  out.push({ ok: true, t: v.go.mode === 'walk' ? `숙소에서 걸어서 ${v.go.min}분이에요` : `숙소에서 택시로 약 ${v.go.min}분이에요 (걸으면 15분 넘게 걸려요)` });
  if (v.wait > 0) out.push({ ok: false, t: `${v.s.hours.split('~')[0]}에 문을 열어서 ${v.wait}분 기다려요` });
  if (v.lockers !== null) out.push(v.lockerShort
    ? { ok: false, t: `${hm(v.at)}에 ${ask.need.carrier ? '큰 ' : ''}사물함이 ${v.lockers}칸만 남아 있어요. 짐을 한 칸에 모아 넣어요` }
    : { ok: true, t: `${hm(v.at)}에 ${ask.need.carrier ? '큰 ' : ''}사물함이 ${v.lockers}칸 남아 있어요` });
  if (v.showerAt !== null) {
    if (v.showerDelay) out.push({ ok: false, t: `샤워가 붐벼서 ${hm(v.showerAt)}부터 자리가 나요 (${v.showerDelay}분 늦게)` });
    else out.push({ ok: true, t: `${hm(v.showerAt)}쯤 샤워 ${v.showerFree}자리가 비어 있어요` });
    if (v.showerWait) out.push({ ok: false, t: `${ask.party}명이 ${v.showerFree}자리를 번갈아 써서 약 ${v.showerWait}분 더 걸려요` });
  }
  if (ask.lang !== 'ko') out.push(v.langOk ? { ok: true, t: `${LANG_NAME[ask.lang]} 안내를 받을 수 있어요` } : { ok: false, t: `${LANG_NAME[ask.lang]} 안내가 없어요` });
  const rent = ['shoes', 'clothes'].filter(k => ask.need[k]);
  if (rent.length) out.push({ ok: true, t: `${rent.map(k => k === 'shoes' ? '러닝화' : '러닝복').join('·')}${ask.need.clothes ? '을' : '를'} 빌릴 수 있어요` }); // 러닝복을 / 러닝화를
  return out;
}

function guide(v, lodging, ask, price) {
  const L = ask.lang, s = withKo(v.s.name, L), l = withKo(lodging.name, L);
  const go = { ko: v.go.mode === 'walk' ? `걸어서 ${v.go.min}분` : `택시로 약 ${v.go.min}분`, en: v.go.mode === 'walk' ? `a ${v.go.min}-minute walk` : `about ${v.go.min} minutes by taxi`, zh: v.go.mode === 'walk' ? `步行${v.go.min}分鐘` : `搭計程車約${v.go.min}分鐘` }[L];
  const what = { ko: price.base === 'runPass' ? '짐을 맡기고 가볍게 달린 뒤 씻어요' : price.base === 'showerOnly' ? '샤워만 하고 가요' : '짐만 맡기고 가볍게 다녀와요', en: price.base === 'runPass' ? 'leave your bags, run light, then shower' : price.base === 'showerOnly' ? 'just take a shower' : 'leave your bags and go light', zh: price.base === 'runPass' ? '寄放行李、輕鬆跑步後洗澡' : price.base === 'showerOnly' ? '只洗澡' : '寄放行李、輕鬆出發' }[L];
  if (L === 'en') return `From ${l}, it's ${go} to ${s}. Arrive around ${hm(v.at)}, ${what}. ${won(price.per).replace('원', ' won')} per person.`;
  if (L === 'zh') return `從${l}到${s}${go}，約${hm(v.at)}抵達，${what}。每人${won(price.per).replace('원', '韓元')}。`;
  return `${l}에서 ${go}이면 ${s}에 ${hm(v.at)}쯤 닿아요. ${what}. 1인 ${won(price.per)}이에요.`;
}

// ── 화면 ──────────────────────────────────────────────
function chipRow(key, label, values, current, multi) {
  return `<div class="row" role="group" aria-label="${label}"><b>${label}</b>` +
    values.map(([v, text]) => `<button class="fchip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${multi ? !!current[v] : String(current) === String(v)}">${esc(text)}</button>`).join('') +
    '</div>';
}

function init({ areas, stations }, P) {
  const ask = { area: 'jeju-city', lodging: 'tapdong-stay', leave: 1050, need: { bag: true, shower: true }, party: 3, lang: 'en' };
  let selected = 0;

  function drawForm() {
    $('psForm').innerHTML =
      chipRow('area', '동네', areas.map(a => [a.id, a.name.ko]), ask.area) +
      chipRow('lodging', '숙소', P.lodgings.filter(l => l.area === ask.area).map(l => [l.id, l.name.ko]), ask.lodging) +
      chipRow('leave', '나설 때', [[540, '09:00'], [780, '13:00'], [1020, '17:00'], [1050, '17:30'], [1170, '19:30']], ask.leave) +
      chipRow('need', '필요한 것', NEEDS, ask.need, true) +
      chipRow('party', '인원', [[1, '혼자'], [2, '2명'], [3, '3명'], [4, '4명']], ask.party) +
      chipRow('lang', '안내 언어', [['ko', '한국어'], ['en', 'English'], ['zh', '中文']], ask.lang);
  }

  $('psForm').addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (k === 'need') {
      ask.need[v] = !ask.need[v];
      if (v === 'carrier' && ask.need.carrier) ask.need.bag = false; // 캐리어 칸에 가방도 같이 넣어요
      if (v === 'bag' && ask.need.bag) ask.need.carrier = false;
      if (v === 'move' && ask.need.move && !ask.need.bag && !ask.need.carrier) ask.need.bag = true; // 옮기려면 먼저 맡겨야 해요
    } else if (['leave', 'party'].includes(k)) ask[k] = Number(v);
    else ask[k] = v;
    if (k === 'area') ask.lodging = P.lodgings.find(l => l.area === v).id;
    selected = 0;
    drawForm(); kit.run();
  });

  $('psResult').addEventListener('click', e => {
    const pick = e.target.closest('[data-ps-pick]');
    if (pick) { selected = Number(pick.dataset.psPick); kit.run({ quiet: true }); $('psResult').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const book = e.target.closest('[data-ps-book]');
    if (book) fillTicket(JSON.parse(book.dataset.psBook));
    const route = e.target.closest('[data-ps-route]');
    if (route) { // 이 동네로 편도 코스 찾기를 열어요
      const chip = document.querySelector(`#rtForm .fchip[data-k="area"][data-v="${route.dataset.psRoute}"]`);
      if (chip && chip.getAttribute('aria-pressed') !== 'true') chip.click();
    }
  });

  // 런 패스 예약 화면을 고른 구성으로 채워요
  function fillTicket(t) {
    $('tbLabel').textContent = `${t.station} · ${t.time} · ${t.party}명`;
    $('tbTitle').textContent = t.title;
    $('tbSub').textContent = t.sub;
    $('tbPrice').textContent = t.total;
    $('tbMove').checked = !!t.move;
    $('tbShoes').checked = !!t.shoes;
  }

  function draw() {
    const need = ask.need;
    last = null;
    if (!Object.values(need).some(Boolean)) {
      $('psResult').innerHTML = emptyHtml({
        title: '필요한 것을 하나 이상 골라 주세요',
        why: '짐 보관, 샤워, 러닝화 빌리기처럼 스테이션에서 쓸 것을 고르면 알맞은 이용권을 찾아 드려요.',
        tips: ['"필요한 것"에서 짐 맡기기나 샤워를 골라 보세요'], canReset: true
      });
      return;
    }
    const { lodging, ok, no } = pickStations(stations, P, ask);
    const price = passLines(need, ask.party, P);
    if (!ok.length) {
      $('psResult').innerHTML = emptyHtml({
        title: '조건에 맞는 스테이션이 없어요',
        why: `${hm(ask.leave)}에 나서면 이 동네 스테이션이 문을 닫았거나, 고른 것을 모두 갖춘 곳이 없어요.`,
        tips: ['나서는 시각을 앞당겨 보세요', '필요한 것을 하나 줄여 보세요', '다른 동네를 골라 보세요'],
        extra: no.length ? `<p class="pick-head">맞지 않는 곳</p><ul class="rt-why">${no.map(n => `<li class="warn">${esc(n.s.name.ko)}: ${esc(n.why)}</li>`).join('')}</ul>` : ''
      });
      return;
    }
    const v = ok[Math.min(selected, ok.length - 1)];
    const taxi = v.go.mode === 'taxi' ? v.go.won : 0;
    const total = price.per * ask.party + taxi;
    const L = ask.lang;
    last = { ok, v, lodging, price, total, taxi };
    const title = price.base === 'runPass' ? '런 패스 1회권' : price.base === 'showerOnly' ? '샤워 이용권' : price.base === 'lockerOnly' ? '짐 보관 이용권' : '대여만';
    const extras = price.lines.filter(l => !['runPass', 'showerOnly', 'lockerOnly'].includes(l.key)).map(l => l.name);
    const book = JSON.stringify({
      station: v.s.name.ko, time: `${hm(v.at)} 도착`, party: ask.party, title,
      sub: [price.lines[0]?.sub, ...extras].filter(Boolean).join(' · '),
      total: won(price.per * ask.party), move: !!need.move, shoes: !!need.shoes
    });

    $('psResult').innerHTML = `
      <div class="rt-main">
        <p class="label">${esc(lodging.name.ko)}에서 ${hm(ask.leave)} 출발 · ${ask.party === 1 ? '혼자' : ask.party + '명'}</p>
        <h3 class="rt-title">${v.s.icon} ${esc(v.s.name.ko)} · ${title}</h3>
        <div class="rt-stats">
          <div><b>${v.go.mode === 'walk' ? '걸어서 ' : '택시 '}${v.go.min}분</b><small>숙소에서</small></div>
          <div><b>${hm(v.at)}</b><small>도착</small></div>
          <div><b>${won(price.per)}</b><small>1인</small></div>
          <div><b>${won(total)}</b><small>${ask.party}명 합계${taxi ? ' (택시 포함)' : ''}</small></div>
        </div>
        <ul class="rt-why">${reasons(v, ask).map(x => `<li class="${x.ok ? 'ok' : 'warn'}">${esc(x.t)}</li>`).join('')}</ul>
        <div class="tp-cost">
          ${price.lines.map(l => `<div><span>${esc(l.name)}${l.key === price.base && price.disc ? ` (${Math.round(price.disc * 100)}% 할인)` : ''}</span><b>${won(l.won)}</b></div>`).join('')}
          <div><span>1인 합계 × ${ask.party}명</span><b>${won(price.per * ask.party)}</b></div>
          ${taxi ? `<div><span>숙소 → 스테이션 택시 (한 대, 어림)</span><b>${won(taxi)}</b></div>` : ''}
          <div class="sum"><span>합계</span><b>${won(total)}</b></div>
        </div>
        ${price.saved ? `<p class="backup">짐 보관과 샤워를 따로 사면 1인 ${won(P.items.lockerOnly.won + P.items.showerOnly.won)}이에요. 런 패스로 묶으면 ${won(price.saved)} 싸고 음료 1잔도 들어 있어요.</p>` : ''}
        ${need.move ? '<p class="backup">짐을 받을 도착 스테이션은 편도 코스를 고르면 정해져요. 같은 동네 스테이션이면 어디든 옮겨 드려요.</p>' : ''}
        <div class="rt-guide" lang="${L === 'zh' ? 'zh-Hant' : L}"><b>${{ ko: '한국어 안내', en: 'English guide', zh: '中文說明' }[L]}</b><p>${esc(guide(v, lodging, ask, price))}</p></div>
        <button class="btn" data-go="ticketBuy" data-ps-book='${esc(book)}'>이 구성으로 예약하기</button>
        <button class="btn ghost" data-go="routes" data-ps-route="${esc(ask.area)}">🧭 여기서 출발하는 편도 코스 찾기</button>
      </div>
      ${ok.length > 1 ? `<p class="pick-head">다른 스테이션</p>
      <ol class="picks">${ok.slice(0, 4).map((x, i) => x === v ? '' : `
        <li class="pick">
          <span class="rank">${x.s.icon}</span>
          <div class="grow">
            <strong>${esc(x.s.name.ko)}</strong>
            <div class="meta">${x.go.mode === 'walk' ? '걸어서' : '택시'} ${x.go.min}분 · ${hm(x.at)} 도착${x.showerAt !== null ? ` · 샤워 ${x.showerDelay ? hm(x.showerAt) + '부터' : x.showerFree + '자리'}` : ''}${x.lockers !== null ? ` · 사물함 ${x.lockers}칸` : ''}${ask.lang !== 'ko' && !x.langOk ? ` · ${LANG_NAME[ask.lang]} 안내 없음` : ''}</div>
            <button class="more" data-ps-pick="${i}">이 스테이션으로 보기 ›</button>
          </div>
        </li>`).join('')}</ol>` : ''}
      ${no.length ? `<p class="pick-head">맞지 않는 곳</p><ul class="rt-why">${no.map(n => `<li class="warn">${esc(n.s.name.ko)}: ${esc(n.why)}</li>`).join('')}</ul>` : ''}`;
  }

  // 결과 화면 도구: 로딩, 다시 받기(다음 스테이션), 입력 바꾸기, 친구에게 보낼 글
  const first = { ...ask, need: { ...ask.need } };
  let last = null;
  const kit = resultKit({
    box: $('psResult'), form: $('psForm'), screen: 'pass', kind: '런 패스',
    steps: ['숙소에서 가까운 스테이션 찾는 중', '문 여는 시간·샤워 자리 확인하는 중', '이용권 묶어서 값 계산하는 중'],
    draw,
    again() {
      const n = last?.ok.length || 0; if (n < 2) return null;
      selected = (Math.min(selected, n - 1) + 1) % n;
      return selected === 0 ? '처음 추천한 스테이션으로 돌아왔어요.' : `다른 스테이션을 골랐어요 (${selected + 1}/${n}).`;
    },
    copy() {
      const { v, lodging, price, total, taxi } = last;
      const title = price.base === 'runPass' ? '런 패스 1회권' : price.base === 'showerOnly' ? '샤워 이용권' : price.base === 'lockerOnly' ? '짐 보관 이용권' : '대여만';
      return shareText('런 패스', [
        `🎟️ ${v.s.name.ko} · ${title}`,
        `${lodging.name.ko}에서 ${v.go.mode === 'walk' ? '걸어서' : '택시로'} ${v.go.min}분 · ${hm(v.at)} 도착`,
        `포함: ${price.lines.map(l => l.name).join(', ')}`,
        `1인 ${won(price.per)} · ${ask.party}명 합계 ${won(total)}${taxi ? ' (택시 포함)' : ''}`,
        '여기서 짐 맡기고 같이 달리자!'
      ], 'pass');
    },
    reset() { Object.assign(ask, first, { need: { ...first.need } }); selected = 0; drawForm(); }
  });

  drawForm(); kit.run({ quiet: true });
}

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

Promise.all([getJSON('data/stations.json'), getJSON('data/pass.json')])
  .then(([st, p]) => init(st, p))
  .catch(() => {
    $('psResult').innerHTML = '<p class="ores-empty">스테이션 정보를 불러오지 못했어요. 파일을 바로 열었다면 웹 서버(GitHub Pages나 python -m http.server)로 열어 주세요.</p>';
  });
