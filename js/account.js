// 로그인 없이 쓰기 / 로그인하고 쓰기, 그리고 내 기록(#my) 화면
// - 로그인 없이: 모든 기능을 그대로 쓰고, 서버에는 아무것도 저장하지 않아요. Supabase 코드도 불러오지 않아요.
// - 로그인하고: Google로 로그인하고, 저장하기를 누른 것만 Supabase에 저장해요.
// 저장하는 기록은 세 가지예요: 내 계획(plans), 달리기 기록(runs), 찜(favorites). 표와 규칙은 supabase/migrations/에 있어요.
// 대화 원문, 이름, 위치는 저장하지 않아요.

import { favs, paintFavs } from './fav.js';

const URL_ = 'https://qvwcuxkzljmnlxwxstws.supabase.co';
// 공개해도 되는 키예요. 남의 기록은 이 키로 볼 수 없게 데이터베이스 규칙(RLS)이 막아요
const KEY = 'sb_publishable_1qwif2uKD_I7UJeEeMz2Xg_lbTuHA-d';
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm';
const TOKEN = 'sb-qvwcuxkzljmnlxwxstws-auth-token'; // 로그인한 적이 있는지 보는 자리 (supabase-js가 만들어요)

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const say = msg => window.toast?.(msg);
// 브라우저가 저장을 막아도 사이트는 그대로 돌아가야 해요
const box = kind => ({
  get: k => { try { return window[kind].getItem(k); } catch { return null; } },
  set: (k, v) => { try { window[kind].setItem(k, v); } catch { /* 저장하지 못해도 괜찮아요 */ } },
  del: k => { try { window[kind].removeItem(k); } catch { /* 위와 같아요 */ } }
});
const local = box('localStorage'), tab = box('sessionStorage');

let db = null, user = null, notice = '';
const go = name => { location.hash = name; };

// ── 로그인 ────────────────────────────────────────────
let opening = null;
function open() {
  opening ||= import(LIB).then(({ createClient }) => {
    db = createClient(URL_, KEY, { auth: { flowType: 'pkce' } });
    db.auth.onAuthStateChange((ev, s) => { const was = user?.id; user = s?.user || null; if (was !== user?.id) onUser(); });
    return db;
  }).catch(e => { opening = null; throw e; });
  return opening;
}

function onUser() {
  $('acctBtn').textContent = user ? '내 기록' : '로그인';
  $('homeChoice').hidden = !!user || local.get('rs-guest') === '1';
  if (!user) { favs.clear(); paintFavs(); }
  if (location.hash === '#my') draw();
}

async function login() {
  const btn = $('loginBtn');
  btn.disabled = true; notice = '';
  try {
    // Google 설정이 아직이면 낯선 오류 화면으로 보내지 않고 여기서 알려요
    const set = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY } }).then(r => r.json());
    if (!set.external?.google) throw new Error('google_off');
    await open();
    tab.set('rs-login', '1');
    const { error } = await db.auth.signInWithOAuth({
      provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } }
    });
    if (error) throw error;
  } catch (e) {
    tab.del('rs-login');
    notice = e.message === 'google_off' ? 'Google 로그인을 아직 준비하는 중이에요. 지금은 로그인 없이 모든 기능을 쓸 수 있어요.'
      : '로그인 서버에 연결하지 못했어요. 잠시 뒤 다시 눌러 주세요.';
    draw();
  }
}

// ── 저장하기 ──────────────────────────────────────────
const TABLE = { plan: 'plans', run: 'runs', fav: 'favorites' };
const DONE = { plan: '내 계획에 저장했어요', run: '달리기 기록에 저장했어요', fav: '찜했어요' };
const oops = e => /record_limit/.test(e?.message) ? '한 종류에 300개까지만 저장할 수 있어요. 안 쓰는 기록을 지워 주세요'
  : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요';

// 로그인하지 않았으면 담아 두고 로그인 화면으로 가요. 로그인하고 돌아오면 이어서 저장해요
function needLogin(kind, row) {
  tab.set('rs-pending', JSON.stringify({ kind, row, at: Date.now() }));
  notice = '저장하려면 로그인이 필요해요. 로그인하면 방금 고른 것을 바로 저장해 드려요.';
  go('my');
}
async function save(kind, row) {
  if (local.get(TOKEN) && !user) await ready; // 막 들어왔으면 로그인 확인이 끝나길 기다려요
  if (!user) { needLogin(kind, row); return false; }
  const { error } = await db.from(TABLE[kind]).insert(row);
  if (error && error.code !== '23505') { say(oops(error)); return false; } // 23505: 이미 찜한 것
  if (kind === 'fav') { favs.add(`${row.kind}|${row.item_id}`); paintFavs(); }
  say(DONE[kind]);
  return true;
}
async function savePending() {
  const p = JSON.parse(tab.get('rs-pending') || 'null');
  tab.del('rs-pending');
  if (p && Date.now() - p.at < 30 * 60000) await save(p.kind, p.row);
}

// 대화창 결과 카드에서 우리 데이터로 만든 줄만 옮겨 적어요. 대화 말풍선의 글은 담지 않아요
const SLOTS = ['task', 'area', 'km', 'time', 'dinner', 'kinds', 'party', 'flight', 'flightType', 'checkout', 'shoes',
  'who', 'kid', 'stroller', 'wants', 'start', 'hours', 'split', 'sky', 'rain'];
const txt = el => el?.textContent.replace(/\s+/g, ' ').trim().slice(0, 160) || '';
export function snapshot(el) {
  const lines = [];
  el.querySelectorAll('.ag-card').forEach(c => c.querySelectorAll(':scope > strong, :scope > small').forEach(x =>
    lines.push(x.tagName === 'STRONG' ? { a: txt(x) } : { b: txt(x) })));
  el.querySelectorAll('.rt-main').forEach(m => {
    lines.push({ a: txt(m.querySelector('.rt-title')) });
    m.querySelectorAll('.tl li').forEach(li => lines.push({ t: txt(li.querySelector('time')), a: txt(li.querySelector('strong')), b: txt(li.querySelector('small')) }));
    const sum = m.querySelector('.tp-cost .sum'); if (sum) lines.push({ b: `${txt(sum.querySelector('span'))} ${txt(sum.querySelector('b'))}` });
  });
  while (new Blob([JSON.stringify(lines)]).size > 10000) lines.pop();
  return { title: (lines.find(x => x.a)?.a || '').slice(0, 110), lines };
}

async function toggleFav(b) {
  const [kind, item_id] = b.dataset.fav.split('|');
  if (!favs.has(b.dataset.fav)) return save('fav', { kind, item_id });
  const { error } = await db.from('favorites').delete().eq('kind', kind).eq('item_id', item_id);
  if (error) return say('찜을 풀지 못했어요. 다시 눌러 주세요');
  favs.delete(b.dataset.fav); paintFavs(); say('찜을 풀었어요');
  if (location.hash === '#my') draw();
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-fav], [data-save-plan], [data-save-run]');
  if (!b || b.disabled) return;
  b.disabled = true;
  try {
    if (b.dataset.fav) return await toggleFav(b);
    if ('saveRun' in b.dataset) return void await save('run', window.currentRun());
    const el = b.closest('.bubble'), slots = {};
    SLOTS.forEach(k => { if (el.plan.slots[k] !== undefined && el.plan.slots[k] !== null) slots[k] = el.plan.slots[k]; });
    if (await save('plan', { task: el.plan.task, slots, ...snapshot(el) })) { b.textContent = '✓ 저장했어요'; b.dataset.done = '1'; }
  } catch (err) {
    console.error(err); say(oops(err));
  } finally { b.disabled = b.dataset.done === '1'; }
});

// ── 내 기록 화면 ───────────────────────────────────────
const TASK = { run: '🏃 코스와 저녁', checkout: '🧳 떠나는 날', activity: '🌦️ 날씨·동행 활동' };
const KIND = { course: ['코스', 'routes'], station: ['스테이션', 'stations'], place: ['저녁 가게', 'dinner'], oreum: ['오름', 'oreums'], activity: ['활동', 'activity'] };
const day = s => new Date(s).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
let names = null;
async function loadNames() { // 기록에는 항목 번호만 있어서, 이름은 사이트 데이터에서 찾아요
  if (names) return names;
  const get = f => fetch(`data/${f}.json`).then(r => r.json());
  const [st, co, pl, or, ac] = await Promise.all(['stations', 'courses', 'places', 'oreums', 'activities'].map(get));
  const n = {}; st.stations.forEach(s => { n['station|' + s.id] = s.name.ko; });
  co.courses.forEach(c => { n['course|' + c.id] = `${n['station|' + c.a]} ↔ ${n['station|' + c.b]} · ${c.km}km`; });
  pl.places.forEach(p => { n['place|' + p.id] = p.name.ko; });
  or.forEach(o => { n['oreum|' + o.id] = o.name; });
  ac.activities.forEach(a => { n['activity|' + a.id] = a.name; });
  return names = n;
}

const privacy = `<details class="my-info"><summary>무엇을 저장하나요?</summary><ul>
  <li><b>저장해요:</b> 저장하기를 누른 계획의 조건과 결과, 달리기 기록(코스·시간·날짜·인원), 찜한 항목</li>
  <li><b>Google에서 받아요:</b> 이메일, 이름, 프로필 사진 주소. 로그인할 때 Google이 함께 보내 주고, 계정을 구분하는 데만 써요</li>
  <li><b>저장하지 않아요:</b> 대화에 적은 글, 전화번호, 위치, 숙소 이름, 아이 이름</li>
  <li><b>보관:</b> 계획은 30일 뒤 자동으로 지워져요. 나머지는 직접 지우거나 탈퇴할 때까지 보관해요</li>
  <li><b>보관하는 곳:</b> Supabase 서울 지역 서버. 다른 이용자는 볼 수 없어요</li></ul></details>`;

function drawGuest() {
  $('myBody').innerHTML = `
    ${notice ? `<p class="rt-alert soft" role="status">${esc(notice)}</p>` : ''}
    <div class="my-choice">
      <div class="card"><b>로그인 없이 쓰기</b><p class="sub">코스, 대화, 러닝 카드를 모두 쓸 수 있어요. 기록은 저장되지 않아요.</p>
        <button class="btn ghost" data-guest>로그인 없이 쓰기</button></div>
      <div class="card"><b>로그인하고 쓰기</b><p class="sub">내 계획, 달리기 기록, 찜을 저장하고 다른 기기에서도 다시 봐요.</p>
        <label class="my-agree"><input type="checkbox" id="agree"> 만 14세 이상이고, 아래 저장 안내에 동의해요</label>
        <button class="btn" id="loginBtn" disabled>Google로 로그인</button></div>
    </div>${privacy}`;
}

let turn = 0;
async function draw() {
  const me = ++turn;
  $('myTitle').textContent = user ? '다시 보고, 다시 달려요' : '어떻게 쓸까요?';
  if (!user) return drawGuest();
  $('myBody').innerHTML = '<p class="sub" role="status">기록을 불러오는 중이에요…</p>';
  try {
    const all = await Promise.all([
      db.from('plans').select('*').order('created_at', { ascending: false }),
      db.from('runs').select('*').order('ran_on', { ascending: false }).order('created_at', { ascending: false }),
      db.from('favorites').select('*').order('created_at', { ascending: false }), loadNames()]);
    if (me !== turn || !user) return; // 그사이 로그아웃했거나 다시 그렸으면 버려요
    const bad = all.slice(0, 3).find(r => r.error); if (bad) throw bad.error;
    const [plans, runs, fav] = all.map(r => r.data), n = all[3];
    favs.clear(); fav.forEach(f => favs.add(`${f.kind}|${f.item_id}`)); paintFavs();
    records = { plans, runs };
    const del = (t, id, what) => `<button class="my-del" data-del="${t}|${esc(id)}" aria-label="${esc(what)} 지우기">지우기</button>`;
    const empty = (t, to, label) => `<p class="my-empty">${t} <button class="more" data-go="${to}">${label} ›</button></p>`;
    $('myBody').innerHTML = `
      <p class="sub">${esc(user.email || 'Google 계정')}으로 로그인했어요</p>
      <div class="section-title">내 계획 ${plans.length}개</div>
      ${plans.map((p, i) => `<details class="card my-item"><summary><span class="chip">${TASK[p.task]}</span><b>${esc(p.title)}</b><small>${day(p.created_at)} 저장 · ${day(p.expires_at)}에 자동으로 지워져요</small></summary>
        <ul class="my-lines">${p.lines.map(x => `<li>${x.t ? `<time>${esc(x.t)}</time> ` : ''}${x.a ? `<b>${esc(x.a)}</b>` : ''}${x.b ? `<small>${esc(x.b)}</small>` : ''}</li>`).join('')}</ul>
        <p class="note" style="text-align:left">저장한 날의 예시 날씨로 짠 계획이에요.</p>
        <div class="my-act"><button class="ag-chip" data-redo="${i}">이 조건으로 다시 짜기</button>${del('plans', p.id, p.title)}</div></details>`).join('')
        || empty('아직 저장한 계획이 없어요.', 'chat', '대화로 짜 보기')}
      <div class="section-title">달리기 기록</div>
      ${runs.length ? `<div class="stats my-stats"><div class="stat"><b>${runs.length}번</b><small>달린 횟수</small></div><div class="stat"><b>${Math.round(runs.reduce((s, r) => s + Number(r.km), 0) * 10) / 10}km</b><small>총 거리</small></div></div>
      <div class="card">${runs.map((r, i) => `<div class="my-row"><div class="grow"><b>${esc(n['course|' + r.course_id] || '지금은 없는 코스')}</b><small>${day(r.ran_on)} · ${r.minutes}분 · ${r.night ? '해 진 뒤' : '낮'}</small></div>
        <button class="ag-chip" data-recard="${i}">카드 다시 만들기</button>${del('runs', r.id, '달리기 기록')}</div>`).join('')}</div>`
        : empty('아직 저장한 달리기가 없어요.', 'card', '러닝 카드 만들기')}
      <div class="section-title">찜 ${fav.length}개</div>
      ${fav.length ? `<div class="card">${fav.map(f => `<div class="my-row"><div class="grow"><b>${esc(n[`${f.kind}|${f.item_id}`] || '지금은 없는 항목')}</b><small>${KIND[f.kind][0]}</small></div>
        <button class="ag-chip" data-go="${KIND[f.kind][1]}">${KIND[f.kind][0]} 화면으로</button>${del('favorites', f.id, '찜')}</div>`).join('')}</div>`
        : empty('아직 찜한 곳이 없어요.', 'oreums', '오름 둘러보기')}
      <div class="my-end"><button class="btn ghost" data-out>로그아웃</button>
        <button class="btn ghost" data-sure="wipe">내 기록 모두 지우기</button>
        <button class="btn ghost" data-sure="leave">탈퇴하기 (계정과 기록 모두 지우기)</button></div>${privacy}`;
  } catch (e) {
    console.error(e);
    if (me === turn) $('myBody').innerHTML = '<p class="rt-alert soft" role="alert">기록을 불러오지 못했어요. 저장한 기록은 그대로 있으니 잠시 뒤 다시 해 주세요.</p><button class="btn ghost" data-retry>다시 불러오기</button>';
  }
}

let records = { plans: [], runs: [] };
$('myBody').addEventListener('change', e => { if (e.target.id === 'agree') $('loginBtn').disabled = !e.target.checked; });
$('myBody').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'loginBtn') return login();
  if ('guest' in d) return guest();
  if ('retry' in d) return draw();
  if (d.redo) { go('chat'); return window.redoPlan(records.plans[d.redo].slots); }
  if (d.recard) return window.openCard(records.runs[d.recard]);
  if ('out' in d) { await db.auth.signOut({ scope: 'local' }); return say('로그아웃했어요'); }
  if (d.sure && d.armed !== '1') { // 되돌릴 수 없어서 한 번 더 확인해요
    const was = b.textContent; d.armed = '1'; b.textContent = '되돌릴 수 없어요. 한 번 더 누르면 지워요';
    setTimeout(() => { d.armed = ''; b.textContent = was; }, 5000); return;
  }
  if (!d.del && !d.sure) return;
  b.disabled = true;
  let bad = null;
  try {
    if (d.del) { const [t, id] = d.del.split('|'); bad = (await db.from(t).delete().eq('id', id)).error; }
    else if (d.sure === 'wipe') bad = (await Promise.all(Object.values(TABLE).map(t => db.from(t).delete().eq('user_id', user.id)))).find(r => r.error)?.error;
    else {
      bad = (await db.rpc('delete_my_account')).error;
      if (!bad) { await db.auth.signOut({ scope: 'local' }); return say('탈퇴했어요. 계정과 기록을 모두 지웠어요'); }
    }
  } catch (err) { bad = err; }
  say(bad ? '지우지 못했어요. 다시 눌러 주세요' : '지웠어요');
  draw();
});

// ── 로그인 없이 쓰기 ────────────────────────────────────
function guest() {
  const from = tab.get('rs-pending'); // 저장하려다 온 사람은 보던 화면으로 돌려보내요
  local.set('rs-guest', '1'); tab.del('rs-pending'); notice = '';
  $('homeChoice').hidden = true;
  say('로그인 없이 모든 기능을 쓸 수 있어요');
  if (location.hash === '#my') { if (from) history.back(); else go('home'); }
}
$('homeChoice').addEventListener('click', e => { if (e.target.closest('[data-guest]')) guest(); });
window.addEventListener('hashchange', () => { if (location.hash === '#my') draw(); else notice = ''; });

// ── 시작: 로그인한 적이 있거나 막 로그인하고 돌아왔을 때만 서버에 연결해요 ──
const ready = (async () => {
  const back = tab.get('rs-login') === '1', q = new URLSearchParams(location.search);
  tab.del('rs-login');
  onUser(); if (location.hash === '#my') draw();
  if (!back && !local.get(TOKEN)) return;
  try {
    await open();
    const { data } = await db.auth.getSession();
    user = data.session?.user || null;
    if (back) {
      if (!user) { notice = q.get('error') === 'access_denied' ? '로그인을 취소했어요.' : '로그인을 마치지 못했어요. 다시 눌러 주세요.'; }
      history.replaceState(null, '', location.pathname + '#my');
      window.render('my');
    }
    onUser();
    if (!user) return back && draw();
    const { data: f } = await db.from('favorites').select('kind,item_id');
    (f || []).forEach(x => favs.add(`${x.kind}|${x.item_id}`)); paintFavs();
    if (back) { await savePending(); draw(); }
  } catch (e) {
    console.error(e);
    if (back) { notice = '로그인 서버에 연결하지 못했어요. 잠시 뒤 다시 눌러 주세요.'; go('my'); draw(); }
  }
})();
