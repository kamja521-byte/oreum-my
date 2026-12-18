// 오름 페이지: data/oreums.json과 data/weather.json을 읽어
// (1) 조건에 맞는 오름 3곳을 이유와 함께 추천하고 (2) 전체 오름을 조건으로 걸러 보여 줘요.

import { picture } from './picture.js'; // 오름 그림(없으면 프로젝트 색 기본 그림)
import { resultKit, emptyHtml, shareText, checkHtml } from './result-kit.js';
import { favBtn } from './fav.js';
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lvlClass = { '쉬움': 'easy', '보통': 'mid', '어려움': 'hard' };

// ── 추천 점수 ──────────────────────────────────────────
// 왕복 시간은 오르는 시간의 2배로 어림해요(내려올 때 조금 빠르지만 사진·쉬는 시간 포함).
export const roundTrip = o => o.climbMinutes * 2;

const FIT = { // 체력 → 난이도별 점수
  '가볍게': { '쉬움': 3, '보통': 1, '어려움': -4 },
  '보통':   { '쉬움': 1, '보통': 3, '어려움': 0 },
  '힘껏':   { '쉬움': 0, '보통': 2, '어려움': 3 }
};

// ask = { companion, time(분, 0이면 상관없음), energy, region, mood, stroller(bool), rainy(bool) }
export function recommend(oreums, ask) {
  const pool = oreums.filter(o =>
    (!ask.stroller || o.strollerOk) &&
    (!ask.time || roundTrip(o) <= ask.time));

  const scored = pool.map(o => {
    let score = 0;
    const why = [];
    if (ask.companion) {
      if (o.companions.includes(ask.companion)) { score += 3; why.push(`${ask.companion} 여행에 잘 어울려요`); }
      else score -= 1;
    }
    score += FIT[ask.energy][o.difficulty];
    if (FIT[ask.energy][o.difficulty] >= 3) why.push(`'${o.difficulty}' 난이도라 ${ask.energy === '힘껏' ? '제대로 오르고 싶은 날' : ask.energy === '가볍게' ? '가볍게 걷기' : '적당히 땀 내기'} 좋아요`);
    if (ask.region) {
      if (o.region === ask.region) { score += 3; why.push(`${ask.region}쪽이라 가까워요`); }
    }
    if (ask.mood && o.moods.includes(ask.mood)) { score += 2; why.push(`#${ask.mood} 분위기를 볼 수 있어요`); }
    if (ask.rainy) {
      if (o.rainyDayOk) { score += 4; why.push(o.rainyNote); }
      else score -= 6;
    }
    if (ask.stroller) why.push('유모차로 갈 수 있는 길이에요');
    if (ask.time) why.push(`왕복 약 ${roundTrip(o)}분이라 시간 안에 다녀와요`);
    else if (why.length < 2) why.push(`왕복 약 ${roundTrip(o)}분이면 다녀와요`);
    return { o, score, why };
  });

  // 점수가 같으면 더 짧은 오름을 먼저
  scored.sort((a, b) => b.score - a.score || a.o.climbMinutes - b.o.climbMinutes);
  // "다시 받기"면 ask.skip묶음(3곳씩) 뒤의 오름을 보여 줘요
  const start = scored.length > 3 ? ((ask.skip || 0) * 3) % scored.length : 0;
  const top = scored.slice(start).concat(scored.slice(0, start)).slice(0, 3);

  // 맑은 날 추천인데 1위가 비에 약하면, 비가 오면 갈 곳을 하나 더 알려 줘요
  let rainBackup = null;
  if (!ask.rainy && top[0] && !top[0].o.rainyDayOk) {
    rainBackup = scored.find(s => s.o.rainyDayOk && !top.includes(s)) || scored.find(s => s.o.rainyDayOk) || null;
  }
  return { top, rainBackup, poolSize: pool.length, rounds: Math.ceil(scored.length / 3) };
}

// ── 화면 ──────────────────────────────────────────────
const $ = id => document.getElementById(id);

function chipRow(key, label, values, current, { allowNone = true } = {}) {
  return `<div class="row" role="group" aria-label="${label}"><b>${label}</b>` +
    values.map(([v, text]) => `<button class="fchip" data-k="${key}" data-v="${esc(v)}" aria-pressed="${String(current) === String(v)}">${esc(text)}</button>`).join('') +
    '</div>';
}

function init(oreums, weather) {
  // 추천 조건 (기본값)
  const ask = {
    companion: '', time: 0, energy: '보통', region: '', mood: '', stroller: false,
    rainy: weather ? weather.rainChance >= 60 : false
  };
  // 분위기 태그를 많이 나온 순서로
  const moodRank = (() => {
    const f = {}; oreums.forEach(o => o.moods.forEach(m => f[m] = (f[m] || 0) + 1));
    return Object.keys(f).sort((a, b) => f[b] - f[a]);
  })();
  const moodTop = moodRank.slice(0, 6);

  // 오늘 날씨 한 줄
  if (weather) {
    $('pickWeather').innerHTML = `오늘 날씨(예시) · <b>${esc(weather.sky)}</b> · 비 올 확률 ${weather.rainChance}% · ${esc(weather.windDir)} ${weather.windMs}m/s`;
  }

  const pickForm = $('pickForm');
  function drawForm() {
    pickForm.innerHTML =
      chipRow('companion', '누구랑', [['혼자', '혼자'], ['커플', '커플'], ['가족', '가족'], ['친구', '친구']], ask.companion) +
      chipRow('time', '시간', [[60, '1시간 안'], [90, '1시간 반 안'], [0, '상관없음']], ask.time) +
      chipRow('energy', '체력', [['가볍게', '가볍게'], ['보통', '보통'], ['힘껏', '힘껏']], ask.energy) +
      chipRow('region', '지역', [['', '어디든'], ['동', '동'], ['서', '서'], ['남', '남'], ['북', '북'], ['중산간', '중산간']], ask.region) +
      chipRow('mood', '보고 싶은', [['', '아무거나'], ...moodTop.map(m => [m, m])], ask.mood) +
      chipRow('rainy', '날씨', [[false, '☀️ 맑음'], [true, '☂️ 비']], ask.rainy) +
      chipRow('stroller', '유모차', [[false, '없음'], [true, '유모차 있어요']], ask.stroller);
  }
  pickForm.addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (k === 'time') ask.time = Number(v);
    else if (k === 'rainy' || k === 'stroller') ask[k] = v === 'true';
    else if (k === 'companion') ask.companion = ask.companion === v ? '' : v; // 다시 누르면 풀려요
    else ask[k] = v;
    ask.skip = 0;
    drawForm(); kit.run();
  });

  function card(s, rank) {
    const o = s.o;
    return `<li class="pick">
      <span class="rank">${rank}</span>${picture(o, false)}
      <div class="grow">
        <strong>${esc(o.name)}</strong><span class="lvl ${lvlClass[o.difficulty]}">${esc(o.difficulty)}</span>
        <div class="meta">${esc(o.region)} · 오르는 데 ${o.climbMinutes}분 · ${o.rainyDayOk ? '☂️ 비 와도 OK' : '☀️ 맑은 날 추천'}</div>
        <p class="intro">${esc(o.intro)}</p>
        <ul class="why">${s.why.slice(0, 3).map(w => `<li>${esc(w)}</li>`).join('')}</ul>
        <button class="more" data-ore="${esc(o.id)}">전체 목록에서 보기 ›</button> ${favBtn('oreum', o.id, o.name)}
      </div>
    </li>`;
  }

  function drawPick() {
    const { top, rainBackup, poolSize, rounds } = recommend(oreums, ask);
    last = { top, rounds };
    const out = $('pickResult');
    if (!top.length) {
      out.innerHTML = emptyHtml({
        title: '조건에 맞는 오름이 없어요',
        why: `${ask.stroller ? '유모차로 갈 수 있고 ' : ''}${ask.time ? `왕복 ${ask.time}분 안에 다녀올 수 있는 ` : ''}오름을 찾지 못했어요.`,
        tips: [ask.time ? '시간을 "상관없음"이나 더 길게 바꿔 보세요' : '', ask.stroller ? '유모차 조건을 빼 보세요 (유모차로 갈 수 있는 오름은 적어요)' : ''].filter(Boolean)
      });
      return;
    }
    out.innerHTML =
      `<p class="pick-head">${ask.companion ? esc(ask.companion) + ' · ' : ''}${ask.rainy ? '비 오는 날' : '맑은 날'}에 맞는 오름 ${top.length}곳${poolSize < 3 ? ' (조건에 맞는 곳이 적어요)' : ''}</p>` +
      `<ol class="picks">${top.map((s, i) => card(s, i + 1)).join('')}</ol>` +
      (rainBackup ? `<p class="backup">☂️ 비가 오면 대신 <button class="more" data-ore="${esc(rainBackup.o.id)}">${esc(rainBackup.o.name)}</button> · ${esc(rainBackup.o.rainyNote)}</p>` : '');
  }

  // 결과에서 "전체 목록에서 보기" → 목록의 그 오름을 펼쳐서 보여 줘요
  document.querySelector('[data-screen="oreums"]').addEventListener('click', e => {
    const b = e.target.closest('.more[data-ore]'); if (!b) return;
    clearFilters();
    const d = document.getElementById('ore-' + b.dataset.ore);
    if (!d) return;
    d.open = true;
    d.scrollIntoView({ behavior: 'smooth', block: 'center' });
    d.querySelector('summary').focus({ preventScroll: true });
  });

  // ── 전체 목록 (조건 버튼으로 거르기) ──
  const filterBox = $('oreFilter'), list = $('oreList'), count = $('oreCount'), reset = $('oreReset');
  const groups = [
    { key: 'region', label: '지역', values: ['동', '서', '남', '북', '중산간'] },
    { key: 'difficulty', label: '난이도', values: ['쉬움', '보통', '어려움'] },
    { key: 'companions', label: '동행', values: ['혼자', '커플', '가족', '친구'] },
    { key: 'moods', label: '분위기', values: moodRank.slice(0, 8) },
    { key: 'rain', label: '날씨', values: ['비 와도 OK'] }
  ];
  const picked = {};

  function drawFilters() {
    filterBox.innerHTML = groups.map(g => `<div class="row" role="group" aria-label="${g.label}"><b>${g.label}</b>` +
      g.values.map(v => `<button class="fchip" data-k="${g.key}" data-v="${esc(v)}" aria-pressed="${picked[g.key] === v}">${esc(v)}</button>`).join('') +
      '</div>').join('');
  }
  const match = o => Object.entries(picked).every(([k, v]) => {
    if (k === 'rain') return o.rainyDayOk;
    return Array.isArray(o[k]) ? o[k].includes(v) : o[k] === v;
  });
  function drawList() {
    const shown = oreums.filter(match);
    count.textContent = `${shown.length}곳 / 전체 ${oreums.length}곳`;
    reset.hidden = !Object.keys(picked).length;
    if (!shown.length) {
      list.innerHTML = emptyHtml({
        title: '이 조건을 모두 갖춘 오름이 없어요',
        why: `고른 조건: ${Object.values(picked).join(' · ')}`,
        tips: ['조건을 하나 빼 보세요', '분위기나 동행을 다른 것으로 바꿔 보세요']
      });
      return;
    }
    list.innerHTML = shown.map(o => `
      <details class="ore" id="ore-${esc(o.id)}">
        <summary>
          ${picture(o, false)}
          <div class="grow">
            <strong>${esc(o.name)}</strong><span class="lvl ${lvlClass[o.difficulty] || ''}">${esc(o.difficulty)}</span>
            <div class="meta">${esc(o.region)} · 오르는 데 ${o.climbMinutes}분 · ${o.companions.map(esc).join(', ')}${o.strollerOk ? ' · 유모차 OK' : ''}${o.rainyDayOk ? ' · ☂️ 비 와도 OK' : ''}</div>
            <div class="tags">${o.moods.map(m => `<span>#${esc(m)}</span>`).join('')}</div>
          </div>
          <span class="chev" aria-hidden="true">›</span>
        </summary>
        <div class="body">
          ${picture(o, true)}
          <p>${esc(o.intro)}</p>
          ${favBtn('oreum', o.id, o.name)}
          <p class="rain">${o.rainyDayOk ? '☂️ 비 오는 날도 가능' : '☀️ 맑은 날 추천'} · ${esc(o.rainyNote)}</p>
          ${checkHtml(o.check)}
        </div>
      </details>`).join('');
  }
  function clearFilters() {
    if (!Object.keys(picked).length) return;
    Object.keys(picked).forEach(k => delete picked[k]);
    drawFilters(); drawList();
  }
  filterBox.addEventListener('click', e => {
    const b = e.target.closest('.fchip'); if (!b) return;
    const { k, v } = b.dataset;
    if (picked[k] === v) delete picked[k]; else picked[k] = v;
    filterBox.querySelectorAll(`.fchip[data-k="${k}"]`).forEach(x => x.setAttribute('aria-pressed', String(picked[k] === x.dataset.v)));
    drawList();
  });
  reset.addEventListener('click', clearFilters);
  // 전체 목록이 비었을 때의 "입력 바꾸기"·"처음 조건으로"
  list.addEventListener('click', e => {
    const b = e.target.closest('[data-rk]'); if (!b) return;
    if (b.dataset.rk === 'reset') clearFilters();
    else filterBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // 추천 결과 화면 도구: 로딩, 다시 받기(다음 3곳), 입력 바꾸기, 친구에게 보낼 글
  const first = { ...ask };
  let last = null;
  const kit = resultKit({
    box: $('pickResult'), form: pickForm, screen: 'oreums', kind: '오름 추천',
    steps: ['오름 25곳 살펴보는 중', '체력·시간에 맞는 곳 고르는 중', '오늘 날씨에 맞춰 순서 정하는 중'],
    draw: drawPick,
    again() {
      const n = last?.rounds || 0; if (n < 2) return null;
      ask.skip = ((ask.skip || 0) + 1) % n;
      return ask.skip === 0 ? '처음 추천한 3곳으로 돌아왔어요.' : `다음 후보 3곳이에요 (${ask.skip + 1}/${n}).`;
    },
    copy() {
      return shareText('오름 추천', [
        `${ask.companion ? ask.companion + ' · ' : ''}${ask.rainy ? '비 오는 날' : '맑은 날'} · 체력 ${ask.energy}${ask.time ? ` · 왕복 ${ask.time}분 안` : ''}`,
        ...last.top.map((s, i) => `${i + 1}. ⛰️ ${s.o.name} (${s.o.region} · ${s.o.difficulty} · 왕복 약 ${roundTrip(s.o)}분)`),
        last.top[0] ? `→ ${last.top[0].o.intro}` : '',
        '이번 주말 같이 오를래?'
      ], 'oreums');
    },
    reset() { Object.assign(ask, first, { skip: 0 }); drawForm(); }
  });

  $('oreLabel').textContent = `제주 오름 · ${oreums.length}곳`;
  $('homeOreumCount').textContent = `오름 ${oreums.length}곳 중 나에게 맞는 3곳 추천받기`;
  drawForm(); kit.run({ quiet: true }); drawFilters(); drawList();
}

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

Promise.all([getJSON('data/oreums.json'), getJSON('data/weather.json').catch(() => null)])
  .then(([oreums, weather]) => init(oreums, weather))
  .catch(() => {
    const msg = '<p class="ores-empty">오름 목록을 불러오지 못했어요. 파일을 바로 열었다면 웹 서버(GitHub Pages나 python -m http.server)로 열어 주세요.</p>';
    $('pickResult').innerHTML = msg;
    $('oreCount').textContent = '';
    $('oreList').innerHTML = '';
  });
