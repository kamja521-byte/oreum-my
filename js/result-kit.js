// 결과 화면 공통 도구: 입력 → 결과 화면 6곳(편도 코스·짐·샤워 계획·활동·런 패스·저녁 일정·오름 추천)이 같이 써요.
// (1) 결과를 고르는 동안 "바람을 등지고 달리는" 로딩 화면
// (2) 결과 위 도구 줄: 다시 받기 · 입력 바꾸기 · 결과 복사하기(친구에게 보낼 글)
// (3) 조건에 맞는 결과가 없을 때 보여 줄 화면

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SITE = '런스테이션 제주';
const LOAD_MS = 900;   // 로딩 화면을 보여 주는 시간
const STEP_MS = 300;   // 로딩 문구가 바뀌는 간격

// 로딩 그림: 남색 하늘, 주황 점선 길 위를 달리는 점, 등 뒤에서 부는 바람선
const LOADING_SVG = `<svg class="rk-scene" viewBox="0 0 240 72" aria-hidden="true">
  <path class="rk-hill" d="M0 58 C40 40 70 40 104 52 C140 64 170 34 210 38 C226 40 236 46 240 50 L240 72 L0 72 Z"/>
  <path class="rk-route" d="M14 60 C60 46 100 46 136 54 C170 62 200 44 226 42"/>
  <circle class="rk-end" cx="226" cy="42" r="6"/>
  <g class="rk-wind"><path d="M8 18 h34 m-7 -5 l7 5 l-7 5"/><path d="M58 30 h26 m-7 -5 l7 5 l-7 5"/><path d="M30 6 h22 m-6 -4 l6 4 l-6 4"/></g>
  <circle class="rk-runner" r="5"><animateMotion dur="1.2s" repeatCount="indefinite" path="M14 60 C60 46 100 46 136 54 C170 62 200 44 226 42"/></circle>
</svg>`;

// 결과 없음 그림: 끊긴 점선 길과 그 앞에 선 깃발
const EMPTY_SVG = `<svg class="rk-empty-art" viewBox="0 0 120 80" aria-hidden="true">
  <rect width="120" height="80" rx="14" fill="#17252B"/>
  <path d="M0 62 C30 50 50 52 70 58 C90 64 104 56 120 52 L120 80 L0 80 Z" fill="#22363E"/>
  <path d="M14 64 C30 56 44 56 56 60" fill="none" stroke="#F2A57E" stroke-width="3" stroke-dasharray="5 5" stroke-linecap="round"/>
  <path d="M84 58 C94 56 102 54 110 52" fill="none" stroke="#F2A57E" stroke-width="3" stroke-dasharray="5 5" stroke-linecap="round" opacity=".35"/>
  <path d="M64 62 V36" stroke="#F6F4EF" stroke-width="3" stroke-linecap="round"/>
  <path d="M64 37 L80 42 L64 48 Z" fill="#F2A57E"/>
  <circle cx="92" cy="20" r="8" fill="#F2A57E" opacity=".85"/>
</svg>`;

// 조건에 맞는 결과가 없을 때의 화면.
// title: 한 줄 제목, why: 왜 없는지, tips: 이렇게 바꿔 보세요(배열), extra: 그 아래 덧붙일 HTML
// 사실과 다를 수 있는 정보(data/의 check)를 "확인 필요"로 보여 줘요. 여러 목록을 주면 겹치는 것은 한 번만 적어요.
export function checkHtml(...lists) {
  const all = [...new Set(lists.flat().filter(Boolean))];
  if (!all.length) return '';
  const safe = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<p class="chk"><b>확인 필요</b> ${all.map(safe).join(', ')}</p>`;
}

export function emptyHtml({ title, why = '', tips = [], extra = '', canReset = true }) {
  return `<div class="rk-empty" role="status">
    ${EMPTY_SVG}
    <div class="rk-empty-text">
      <p class="rk-empty-title">${esc(title)}</p>
      ${why ? `<p class="rk-empty-why">${esc(why)}</p>` : ''}
      ${tips.length ? `<p class="rk-empty-tip-head">이렇게 바꿔 보세요</p><ul class="rk-empty-tips">${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="rk-empty-actions">
        <button type="button" class="btn" data-rk="edit">✏️ 입력 바꾸기</button>
        ${canReset ? '<button type="button" class="btn ghost" data-rk="reset">↺ 처음 조건으로</button>' : ''}
      </div>
    </div>
  </div>${extra}`;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 아래 방법으로 */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

// 친구에게 보낼 글: 제목 줄, 내용 줄들, 화면 링크
export function shareText(kind, lines, screen) {
  const link = `${location.origin}${location.pathname}#${screen}`;
  return [`🏃 ${SITE} · ${kind}`, '', ...lines.filter(Boolean), '', `👉 같이 보기: ${link}`].join('\n');
}

/**
 * 결과 화면 하나를 묶어요.
 * box: 결과를 그리는 요소, form: 입력 칩이 있는 요소, screen: data-screen 이름, kind: 결과 이름
 * steps: 로딩 문구들, draw(): 결과를 그리는 함수, again(): 다른 추천으로 넘기고 안내 문구를 돌려줌(없으면 null)
 * copy(): 친구에게 보낼 글(문자열), reset(): 처음 조건으로, dim: 로딩 동안 흐리게 할 요소(지도 등)
 */
export function resultKit({ box, form, screen, kind, steps, draw, again, copy, reset, dim = [] }) {
  let token = 0, note = '';

  function addBar() {
    if (box.querySelector('.rk-empty') || !box.querySelector('.rt-main, .picks')) return;
    const bar = document.createElement('div');
    bar.className = 'rk-bar';
    bar.innerHTML = `<button type="button" class="rk-btn" data-rk="again">🔄 다시 받기</button>
      <button type="button" class="rk-btn" data-rk="edit">✏️ 입력 바꾸기</button>
      <button type="button" class="rk-btn strong" data-rk="copy">📋 결과 복사하기</button>
      <p class="rk-note" role="status" aria-live="polite">${esc(note)}</p>`;
    const anchor = box.querySelector('.rt-main, .picks');
    // 오름 추천처럼 제목 줄(.pick-head)이 결과 바로 위에 있으면 그 위에 놓아요
    const head = anchor.previousElementSibling?.classList.contains('pick-head') ? anchor.previousElementSibling : anchor;
    head.before(bar);
  }

  // 로딩 화면을 보여 준 뒤 결과를 그려요. 칩을 빠르게 여러 번 눌러도 마지막 것만 그려요.
  function run({ quiet = false } = {}) {
    const my = ++token;
    if (quiet) { draw(); addBar(); note = ''; return; }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.setAttribute('aria-busy', 'true');
    dim.forEach(el => el && el.classList.add('rk-dimmed'));
    box.innerHTML = `<div class="rk-loading" role="status">
      ${still ? LOADING_SVG.replace(/<animateMotion[^>]*\/>/, '') : LOADING_SVG}
      <p class="rk-step">${esc(steps[0])}</p>
      <ol class="rk-steps">${steps.map((s, i) => `<li class="${i === 0 ? 'on' : ''}">${esc(s)}</li>`).join('')}</ol>
    </div>`;
    let i = 0;
    const tick = setInterval(() => {
      if (my !== token) return clearInterval(tick);
      i = Math.min(i + 1, steps.length - 1);
      const p = box.querySelector('.rk-step'); if (p) p.textContent = steps[i];
      box.querySelectorAll('.rk-steps li').forEach((li, j) => li.classList.toggle('on', j <= i));
    }, STEP_MS);
    setTimeout(() => {
      clearInterval(tick);
      if (my !== token) return;
      box.removeAttribute('aria-busy');
      dim.forEach(el => el && el.classList.remove('rk-dimmed'));
      draw(); addBar();
      note = '';
    }, LOAD_MS);
  }

  function setNote(t) { // 지금 보이는 결과에만 적고, 다음 결과로 넘기지 않아요
    const p = box.querySelector('.rk-note'); if (p) p.textContent = t;
  }

  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-rk]'); if (!b) return;
    const act = b.dataset.rk;
    if (act === 'again') {
      note = again ? (again() || '') : '';
      if (!note) note = '이 조건에서는 이 결과가 가장 알맞아요.';
      run();
    } else if (act === 'edit') {
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form.classList.remove('rk-flash'); void form.offsetWidth; form.classList.add('rk-flash');
      (form.querySelector('.fchip[aria-pressed="true"]') || form.querySelector('button'))?.focus({ preventScroll: true });
    } else if (act === 'reset') {
      reset && reset();
      run();
    } else if (act === 'copy') {
      const ok = await copyText(copy());
      setNote(ok ? '복사했어요! 메신저에 붙여 넣어 친구에게 보내 보세요.' : '복사하지 못했어요. 브라우저에서 클립보드 사용을 허락해 주세요.');
      b.textContent = ok ? '✅ 복사했어요' : '📋 결과 복사하기';
      setTimeout(() => { b.textContent = '📋 결과 복사하기'; }, 2000);
    }
  });

  // 이 화면으로 들어올 때마다 로딩 화면과 함께 결과를 다시 골라요
  addEventListener('hashchange', () => { if (location.hash === '#' + screen) run(); });

  return { run, setNote };
}
