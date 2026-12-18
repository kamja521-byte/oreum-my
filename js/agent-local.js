// AI 서버 없이 브라우저 안에서 돌아가는 대화 (GitHub Pages용)
// 말 속 단어(한국어·영어·중국어)로 과제와 조건을 알아듣고, 모르는 조건은 버튼으로 되물어요.
// 답의 모양은 AI 테스트 서버(ai-server/server.py)와 같아서 js/agent.js가 똑같이 그려요.
//
// - 과제: run(오늘 달릴 코스와 저녁), checkout(체크아웃 날 짐·샤워·공항), activity(날씨·동행에 맞춘 활동)
// - 되묻기는 최대 2번. 단 비행기 시각·노선은 짐작하지 않고 알려 줄 때까지 계속 물어요.
// - 코스·저녁은 편도 코스(js/routes.js)·저녁 일정(js/dinner.js) 화면과 같은 계산으로 골라요.
//   체크아웃·활동의 시간표는 js/agent.js가 js/trip.js, js/activity.js로 계산해요.

import { findRoutes, reasons as routeReasons, guide as routeGuide, windFromDeg, weatherState } from './routes.js';
import { planEvening, reasons as dinnerReasons, guide as dinnerGuide } from './dinner.js';
import { uncovered, noFood, ro } from './agent-alt.js';

const MAX_ASKS = 2;
export const TASKS = {
  run: { ask: ['area', 'km', 'time', 'dinner', 'party'], required: ['area', 'km', 'time'], hard: [] },
  checkout: { ask: ['flight', 'flightType', 'area', 'checkout', 'km', 'shoes'], required: ['flight', 'flightType', 'area'], hard: ['flight', 'flightType'] },
  activity: { ask: ['area', 'who', 'kid', 'stroller', 'wants', 'start', 'hours'], required: ['area', 'who', 'wants'], hard: [] }
};
const has = (re, t) => re.test(t);
const pad = n => String(n).padStart(2, '0');

// ── 언어 ──────────────────────────────────────────────
export function detectLang(t, prev = 'ko') {
  if (/[가-힣]/.test(t)) return 'ko';
  if (/[一-鿿]/.test(t)) return 'zh';
  if (/[a-z]{2,}/i.test(t)) return 'en';
  return prev;
}

// ── 과제 ──────────────────────────────────────────────
const CUE = {
  checkout: /체크\s?아웃|마지막\s?날|떠나는\s?날|비행기|항공편|공항|캐리어|check.?out|flight|flying|airport|last day|退房|班機|飛機|機場|最後一天/i,
  activity: /아이|애기|아기|애들|아들|딸|가족|유모차|여자\s?친구|남자\s?친구|애인|아내|남편|커플|체력|걷|산책|오름|올레|하이킹|등산|바다|해변|물놀이|수영|실내|미술관|박물관|활동|동행|대신|말고|뭐\s?하|뭘\s?하|kid|child|son|daughter|family|baby|stroller|girlfriend|boyfriend|partner|wife|husband|couple|walk|hike|oreum|beach|swim|indoor|museum|instead|what (can|should) we do|孩子|小孩|家人|寶寶|女朋友|男朋友|情侶|散步|登山|海邊|玩水|室內|做什麼/i,
  run: /달리|달릴|달려|뛰|러닝(?!화)|조깅|코스|\bruns?\b|running|jog|course|跑/i
};
// 이 사이트 데이터로 답할 수 없는 이야기
const OFF = /렌터카|렌트카|항공권|비행기\s?표|(숙소|호텔|펜션|게스트하우스)\s?(추천|예약|찾)|(한라산|백록담|탐방|입산|입장권|티켓).{0,8}예약|환율|면세|병원|약국|주차|쇼핑|car rental|rent a car|book (a )?(hotel|flight)|hotel recommend|exchange rate|hospital|租車|訂房|機票|匯率/i;
function detectTask(t, prevTask, picked) {
  if (picked && prevTask) return prevTask; // 버튼으로 고른 말은 하던 과제 그대로예요
  // 하던 계획을 고치는 말("더 짧게 달릴래요", "시장 대신 해산물")이면 과제를 바꾸지 않아요
  if (prevTask && prevTask !== 'run' && has(CUE.run, t) && !has(CUE.checkout, t) && !has(CUE.activity, t) && !/오늘|지금|코스|today|tonight|course|今天/i.test(t)) return prevTask;
  if (prevTask === 'run' && /대신|말고|instead/i.test(t) && KIND.some(([, re]) => re.test(t)) && !has(CUE.checkout, t)) return 'run';
  if (has(CUE.checkout, t)) return 'checkout';
  if (has(CUE.activity, t)) return 'activity';
  if (has(CUE.run, t)) return 'run';
  return prevTask || null;
}

// ── 조건 알아듣기 ──────────────────────────────────────
const AREA = [
  ['jeju-city', /탑동|용두암|동문|제주\s?시|공항\s?근처|이호|사라봉|용연|tapdong|jeju city|yongduam|dongmun|iho|sarabong|塔洞|濟州市|龍頭岩|東門/i],
  ['aewol', /애월|한림|협재|곽지|한담|금능|aewol|hallim|hyeopjae|gwakji|handam|涯月|翰林|挾才|郭支/i],
  ['seogwipo', /서귀포|올레\s?시장|쇠소깍|보목|seogwipo|soesokkak|bomok|西歸浦|正房/i]
];
const KIND = [
  ['시장', /시장|야시장|market|市場|夜市/i],
  ['해산물', /해산물|회\b|물회|생선|seafood|fish|海鮮/i],
  ['고기·국수', /고기|흑돼지|국수|meat|pork|noodle|bbq|肉|麵/i],
  ['카페·디저트', /카페|디저트|커피|빙수|cafe|café|coffee|dessert|咖啡|甜點|甜品/i],
  ['가볍게', /간단히|가볍게\s?먹|간식|snack|light (bite|meal)|輕食/i]
];
const nearestKm = x => [2.5, 4, 8].reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a);

function parseKm(t) {
  const m = t.match(/(\d+(?:\.\d+)?)\s*(km|k\b|킬로|키로|公里)/i);
  if (m) return nearestKm(Number(m[1]));
  if (/짧게|가볍게\s?(달|뛰)|조금만|살짝|short|easy run|quick run|a bit|短|輕鬆/i.test(t)) return 2.5;
  if (/보통|적당|medium|moderate|normal|一般|普通/i.test(t)) return 4;
  if (/길게|제대로|많이\s?(달|뛰)|long run|\blong\b|長距離|跑久/i.test(t)) return 8;
  return null;
}

function parseSky(t) {
  if (/태풍|강풍|typhoon|gale|颱風|強風/i.test(t)) return 'storm';
  if (/바람.{0,5}(세|강|많이|심)|windy|strong wind|風很大|大風/i.test(t)) return 'strong';
  if (/비\s?(가|와|오|온|올|소식)|우산|장마|\brain|rainy|下雨|雨天/i.test(t)) return 'rain';
  return null;
}

// 시각 찾기: [{ h, m, marker: 'am'|'pm'|null, idx, end }]
function findTimes(t) {
  const out = [];
  const push = (h, m, idx, end, marker) => {
    if (h > 24 || m > 59 || out.some(x => idx < x.end && end > x.idx)) return;
    out.push({ h, m, idx, end, marker });
  };
  for (const x of t.matchAll(/(\d{1,2}):(\d{2})\s*(am|pm|a\.m\.|p\.m\.)?/gi)) push(+x[1], +x[2], x.index, x.index + x[0].length, x[3] ? (/p/i.test(x[3]) ? 'pm' : 'am') : null);
  for (const x of t.matchAll(/(\d{1,2})\s*(시|點)(?!간)\s*(반|半|(\d{1,2})\s*(분|分))?/g)) push(+x[1], x[3] === '반' || x[3] === '半' ? 30 : x[4] ? +x[4] : 0, x.index, x.index + x[0].length, null);
  for (const x of t.matchAll(/(^|[^\d:])(\d{1,2})(?:\.(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/gi)) {
    const idx = x.index + x[1].length;
    push(+x[2], x[3] ? +x[3] : 0, idx, x.index + x[0].length, /p/i.test(x[4]) ? 'pm' : 'am');
  }
  // 영어 "check out at 10"처럼 숫자만 있을 때
  for (const x of t.matchAll(/\bat (\d{1,2})(?![\d:.])(?!\s*(am|pm|a\.m|p\.m))/gi)) push(+x[1], 0, x.index + 3, x.index + x[0].length, null);
  for (const v of out) {
    if (v.marker) continue;
    const before = t.slice(Math.max(0, v.idx - 8), v.idx), after = t.slice(v.end, v.end + 18);
    if (/오후|저녁|밤|下午|晚上|傍晚/.test(before) || /in the (evening|afternoon)|tonight/i.test(after)) v.marker = 'pm';
    else if (/오전|아침|새벽|上午|早上|凌晨/.test(before) || /in the morning/i.test(after)) v.marker = 'am';
    else if (/낮/.test(before)) v.marker = v.h <= 6 ? 'pm' : 'am';
  }
  return out.sort((a, b) => a.idx - b.idx);
}
const to24 = v => v.marker === 'pm' && v.h < 12 ? v.h + 12 : v.marker === 'am' && v.h === 12 ? 0 : v.h % 24;
const hhmm = (h, m) => `${pad(h)}:${pad(m)}`;

// 문장을 쪼개서, 시각이 체크아웃 이야기인지 비행기 이야기인지 같은 마디 안의 단어로 정해요
const CHECKOUT_CUE = /체크\s?아웃|나와|퇴실|check.?out|checking out|退房/i;
const FLIGHT_CUE = /비행기|항공|출발|김포|김해|타이베이|도쿄|flight|fly|flying|plane|depart|takeoff|飛|班機|起飛/i;
function clauses(t) {
  const out = [];
  let start = 0;
  for (const m of t.matchAll(/[,.;!?\n]|그리고|\band\b|이고|인데|하고|then|，|。/gi)) { out.push([start, t.slice(start, m.index)]); start = m.index + m[0].length; }
  out.push([start, t.slice(start)]);
  return out;
}

function parseCheckoutTimes(t, slots, lastAsk) {
  const got = {};
  for (const [, c] of clauses(t)) {
    const co = [...c.matchAll(new RegExp(CHECKOUT_CUE.source, 'gi'))].map(m => ['checkout', m.index]);
    const fl = [...c.matchAll(new RegExp(FLIGHT_CUE.source, 'gi'))].map(m => ['flight', m.index]);
    for (const v of findTimes(c)) {
      // "11시에 나와"처럼 "나와"는 앞에 있는 시각의 말이에요. "숙소에서 나와 6시 비행기"의 6시는 체크아웃이 아니에요
      const cues = [...co, ...fl].filter(([, i]) => i > v.idx || !c.startsWith('나와', i));
      // 버튼으로 이미 고른 시각(조건에 들어간 값)은 다시 읽지 않아요
      const same = [hhmm(v.h, v.m), hhmm(to24(v), v.m)];
      if (same.includes(slots.flight) || same.includes(slots.checkout)) continue;
      // 같은 마디 안에서 시각 바로 앞의 단어를 먼저 봐요. 없으면 가장 가까운 단어, 그것도 없으면 아직 모르는 쪽
      const before = cues.filter(([, i]) => i < v.idx).sort((x, y) => y[1] - x[1])[0];
      const near = before || cues.sort((x, y) => Math.abs(x[1] - v.idx) - Math.abs(y[1] - v.idx))[0];
      // 단서 없는 시각(예: 버튼으로 고른 "19:30")은 방금 물어본 것 중 아직 비어 있는 쪽에만 넣어요
      const open = k => !slots[k] && !got[k] && (lastAsk.includes(k) || !lastAsk.length);
      const kind = near ? near[0] : open('flight') ? 'flight' : open('checkout') ? 'checkout' : null;
      if (kind === 'checkout' && !got.checkout) {
        got.checkout = hhmm(v.marker === 'pm' && v.h < 12 ? v.h + 12 : v.h, v.m); // 체크아웃은 보통 오전이에요
      } else if (kind === 'flight' && !got.flight && !got.flightChoices) {
        // 비행기 시각은 오전·오후가 분명할 때만 써요. "7시", "7:30"처럼 애매하면 되물어요
        if (!v.marker && v.h >= 1 && v.h <= 11) got.flightChoices = [hhmm(v.h, v.m), hhmm(v.h + 12, v.m)];
        else got.flight = hhmm(to24(v), v.m);
      }
    }
  }
  return got;
}

function parseHours(t) {
  if (/반나절|half.?(a )?day|半天/i.test(t)) return 4;
  if (/두세\s?시간|2-3\s?hours|兩三/i.test(t)) return 3;
  if (/한두\s?시간|1-2\s?hours/i.test(t)) return 2;
  const ko = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 };
  let m = t.match(/(\d+(?:\.\d+)?)\s*(시간|hours?|hrs?|小時)(\s*반)?/i);
  let h = m ? Number(m[1]) + (m[3] ? 0.5 : 0) : null;
  if (h === null && (m = t.match(/(한|두|세|네|다섯)\s*시간(\s*반)?/))) h = ko[m[1]] + (m[2] ? 0.5 : 0);
  if (h === null && /시간\s?반/.test(t)) h = 1.5;
  return h === null ? null : [1.5, 2, 3, 4].reduce((a, b) => Math.abs(b - h) < Math.abs(a - h) ? b : a);
}

function parseStart(t, nowH) {
  if (/지금|바로|right now|\bnow\b|現在/i.test(t)) return Math.min(Math.max(nowH + 1, 6), 20);
  const times = findTimes(t.replace(/(\d+(?:\.\d+)?)\s*(시간|hours?|小時)/gi, ' '));
  if (times.length) {
    const v = times[0];
    let h = v.marker ? to24(v) : v.h <= 7 ? v.h + 12 : v.h; // "2시"는 오후 2시로 들어요
    h += v.m >= 30 ? 0.5 : 0;
    if (h >= 6 && h <= 20) return h;
  }
  if (/점심\s?(먹고|후|뒤)|after lunch|午餐後/i.test(t)) return 13;
  if (/아침|오전|morning|上午|早上/i.test(t)) return 10;
  if (/오후|afternoon|下午/i.test(t)) return 14;
  return null;
}

function parseParty(t) {
  let m = t.match(/with (\d|two|three|four) (friends|people|others)/i);
  if (m) return ({ two: 2, three: 3, four: 4 }[m[1].toLowerCase()] || Number(m[1])) + 1;
  if ((m = t.match(/친구\s?(\d|둘|셋|넷)/))) return ({ 둘: 2, 셋: 3, 넷: 4 }[m[1]] || Number(m[1])) + 1;
  if ((m = t.match(/(\d+)\s*(명|people|persons|人)/i))) return Math.min(Number(m[1]), 20);
  if (/넷이|네\s?명|four of us|四個人/i.test(t)) return 4;
  if (/셋이|세\s?명|three of us|三個人/i.test(t)) return 3;
  if (/둘이|두\s?명|커플|여자\s?친구|남자\s?친구|애인|two of us|couple|girlfriend|boyfriend|兩個人|情侶/i.test(t)) return 2;
  if (/혼자|\bsolo\b|alone|by myself|一個人/i.test(t)) return 1;
  return null;
}

function parseKid(t) {
  if (/(\d{1,2})\s*개월|months? old|個月/i.test(t) || /아기|애기|갓난|baby|infant|toddler|寶寶|嬰兒/i.test(t)) return '0-3';
  const m = t.match(/(\d{1,2})\s*(살|세|yo\b|years?|歲)/i);
  if (m) { const a = Number(m[1]); return a <= 3 ? '0-3' : a <= 7 ? '4-7' : a <= 12 ? '8-12' : null; }
  if (/유치원|kindergarten|幼稚園/i.test(t)) return '4-7';
  if (/초등|elementary|國小|小學/i.test(t)) return '8-12';
  return null;
}

function understand(t, task, slots, lastAsk, nowH) {
  const g = {};
  for (const [id, re] of AREA) if (re.test(t)) { g.area = id; break; }
  const far = !g.area && uncovered(t); // 스테이션이 없는 곳이면 동네를 짐작해 넣지 않고 따로 알려요
  if (far) { g.far = far.name; g.nearArea = far.area; }
  const km = parseKm(t); if (km) g.km = km;
  const sky = parseSky(t);
  if (sky) g.sky = sky; // 태풍·강풍이면 달리기 코스를 권하지 않아요
  if (/날씨\s?(가|는)?\s?(좋|맑)|바람\s?(이|은)?\s?(없|약)|nice weather|sunny|天氣很好/i.test(t)) { g.sky = 'today'; g.rain = false; }
  if (sky === 'rain' || sky === 'storm') g.rain = true;
  if (/비\s?(안|없)|no rain|不會下雨/i.test(t)) g.rain = false;

  if (task === 'run') {
    if (/밤|해\s?(진|지고|질)|퇴근|야간|저녁\s?(에|때)\s?(달|뛰)|night|tonight|evening|sunset|晚上|夜跑|夜/i.test(t)) g.time = 'night';
    else if (/아침|오전|낮|점심|morning|afternoon|daytime|早上|白天|下午|中午/i.test(t)) g.time = 'day';
    if (/저녁\s?(은|은요)?\s?(괜찮|됐|안\s?먹|필요\s?없|생략)|no dinner|skip dinner|不用晚餐/i.test(t)) g.dinner = 'none';
    else {
      const kept = t.replace(/\S+\s?(대신|말고)/g, ' '); // "시장 대신 해산물"이면 해산물만
      const kinds = KIND.filter(([, re]) => re.test(kept)).map(([k]) => k);
      const none = noFood(t);
      if (none) { g.dinner = 'want'; g.noFood = none; }
      if (kinds.length) { g.dinner = 'want'; g.kinds = kinds.slice(0, 2); }
      else if (/저녁\s?(먹|식사|도)|밥|맛집|식사|dinner|eat|food|晚餐|吃飯/i.test(t)) g.dinner = 'want';
    }
    const party = parseParty(t); if (party) g.party = party;
  }

  if (task === 'checkout') {
    Object.assign(g, parseCheckoutTimes(t, slots, lastAsk));
    if (/국내선|김포|김해|부산|청주|대구|광주|서울|domestic|gimpo|busan|seoul|國內/i.test(t)) g.flightType = 'domestic';
    if (/국제선|해외|타이베이|대만|도쿄|일본|오사카|상하이|베이징|홍콩|싱가포르|방콕|international|taipei|taiwan|tokyo|japan|osaka|shanghai|beijing|hong kong|singapore|bangkok|國際|台北|臺北|東京|大阪|上海|香港|新加坡/i.test(t)) g.flightType = 'international';
    if (/(신발|러닝화|운동화).{0,8}(있|챙|가져)|(have|brought) (my )?(own )?(running )?shoes|自己有|有帶跑鞋/i.test(t)) g.shoes = false;
    else if (/빌리|빌릴|대여|렌탈|rent|borrow|租/i.test(t)) g.shoes = true;
    if (!g.km && /짧게|조금|short|quick|squeeze/i.test(t)) g.km = 2.5;
  }

  if (task === 'activity') {
    if (/아이|애기|아기|애들|아들|딸|가족|유모차|kid|child|son|daughter|family|baby|stroller|孩子|小孩|家人|寶寶/i.test(t)) g.who = 'family';
    else if (/여자\s?친구|남자\s?친구|애인|아내|와이프|남편|친구|커플|둘이|girlfriend|boyfriend|partner|wife|husband|friend|couple|朋友|情侶/i.test(t)) g.who = 'pair';
    else if (/혼자|\bsolo\b|alone|by myself|一個人/i.test(t)) g.who = 'solo';
    const kid = parseKid(t); if (kid) g.kid = kid;
    if (/유모차\s?(없|안)|no stroller|沒有嬰兒車/i.test(t)) g.stroller = false;
    else if (/유모차|stroller|嬰兒車/i.test(t)) g.stroller = true;
    const wants = [];
    if (/달리|뛰|러닝|조깅|\bruns?\b|running|jog|跑/i.test(t) && !/달리기\s?(말고|대신)|instead of (a )?run|不跑/i.test(t)) wants.push('run');
    if (/걷|산책|오름|올레|하이킹|등산|실내|미술관|박물관|시장|walk|hike|oreum|trail|indoor|museum|market|散步|登山|健行|室內|市場/i.test(t)) wants.push('walk');
    if (/바다|해변|물놀이|수영|스노클|beach|sea\b|swim|snorkel|海邊|玩水|游泳/i.test(t)) wants.push('sea');
    if (wants.length) g.wants = wants;
    const start = parseStart(t, nowH); if (start) g.start = start;
    const hours = parseHours(t); if (hours) g.hours = hours;
  }
  return g;
}

// ── 답 문장 (여행자 언어) ───────────────────────────────
const SAY = {
  ko: {
    help: '저는 세 가지를 도와드려요. 오늘 달릴 코스와 저녁, 떠나는 날 짐·샤워·공항 계획, 비 오는 날이나 아이·친구와 함께할 활동이에요. 어떤 걸 짜 드릴까요?',
    ask: { run: '바람을 등지는 코스를 같이 찾아볼게요. 빠진 조건만 골라 주세요. 직접 적어도 돼요.', checkout: '떠나는 날 계획을 같이 짜 볼게요. 빠진 조건만 골라 주세요. 비행기 시각과 노선은 짐작하지 않고 꼭 여쭤봐요.', activity: '오늘 날씨와 함께 온 분에 맞춰 골라 볼게요. 빠진 조건만 골라 주세요.' },
    hard: '비행기 출발 시각과 국내선·국제선인지 알려 주세요. 이 두 가지는 짐작하지 않고 꼭 여쭤봐요.',
    ampm: ([am, pm]) => `비행기가 오전 ${am}인가요, 저녁 ${pm}인가요? 비행기 시각은 짐작하지 않아요.`,
    plan: { run: '바람을 등지는 코스로 골랐어요. 짐은 출발 스테이션에 두고 가볍게 다녀오세요.', checkout: '아래에 캐리어 맡기기부터 공항까지 시간표를 짰어요.', activity: '오늘 날씨와 함께 온 분에 맞는 활동을 아래에 골랐어요.' },
    stop: '오늘은 바람이 너무 세서 해안 달리기는 권하지 않아요. 샤워·짐 보관만 쓰거나 다른 날로 미뤄 주세요.',
    far: (n, a) => `${n}에는 아직 스테이션이 없어서 코스를 짜 드릴 수 없어요. 가까운 편인 ${ro(a)} 찾아볼까요? 다른 동네를 골라도 돼요.`,
    off: '그건 제가 가진 데이터에 없어서 답해 드릴 수 없어요. 대신 아래 세 가지는 같이 짤 수 있어요.',
    lost: '무슨 말인지 잘 알아듣지 못했어요. 짐작해서 답하지 않을게요. 동네, 거리, 시각, 날씨처럼 바꾸고 싶은 조건을 말해 주세요.'
  },
  en: {
    help: 'I can help with three things: a downwind run and dinner today, a check-out day plan before your flight, or activities for rainy days or trips with kids and friends. Which one?',
    ask: { run: "Let's find a downwind course. Just pick what's missing, or type it.", checkout: "Let's plan your last day. Pick what's missing. I never guess your flight time or flight type.", activity: "I'll match today's weather and your group. Pick what's missing." },
    hard: 'What time is your flight, and is it domestic or international? I never guess these two.',
    ampm: ([am, pm]) => `Is your flight at ${am} or ${pm}? I never guess flight times.`,
    plan: { run: 'Here is a downwind course. Leave your bag at the start station and run light.', checkout: 'Here is your timetable, from dropping your bag to the airport.', activity: "Here are activities that fit today's weather and your group." },
    stop: 'The wind is too strong for a coastal run today. Use the shower and bag storage only, or try another day.',
    far: (n, a) => `There is no station there yet (${n}), so I can't plan a course. Shall I look in ${a}, which is on the closer side? You can pick another area too.`,
    off: "That isn't in my data, so I can't answer it. I can help with the three things below.",
    lost: "I didn't catch that, and I don't want to guess. Tell me what to change, like the area, distance, time or weather."
  },
  zh: {
    help: '我可以幫你三件事：今天順風跑的路線和晚餐、離開當天搭機前的行李・洗澡・機場計畫、下雨天或帶孩子・和朋友一起的活動。要排哪一個？',
    ask: { run: '一起找順風的路線吧。請選缺少的條件，也可以直接輸入。', checkout: '一起排離開當天的計畫。請選缺少的條件。班機時間和航線我不會用猜的。', activity: '我會配合今天的天氣和同行的人來挑。請選缺少的條件。' },
    hard: '請告訴我班機起飛時間，以及是國內線還是國際線。這兩項我不會用猜的。',
    ampm: ([am, pm]) => `班機是上午${am}還是晚上${pm}？班機時間我不會用猜的。`,
    plan: { run: '幫你選了順風的路線。行李寄放在出發站，輕鬆跑吧。', checkout: '下面是從寄放行李到機場的時間表。', activity: '下面是適合今天天氣和同行的人的活動。' },
    stop: '今天風太大，不建議在海邊跑步。可以只用洗澡和寄放行李，或改天再跑。',
    far: (n, a) => `那裡（${n}）還沒有站點，所以沒辦法排路線。要不要改找比較近的${a}？也可以選其他地區。`,
    off: '這個不在我的資料裡，沒辦法回答。下面三件事我可以幫你排。',
    lost: '我沒有聽懂，也不想亂猜。請告訴我要改什麼，例如地區、距離、時間或天氣。'
  }
};

// ── 한 번 주고받기 ─────────────────────────────────────
// input = { message, history, slots, asked, lastAsk, picked(버튼으로 고른 말인지) }, D = { stations, areas, courses, places, weather, rules }
export function localAnswer(input, D) {
  const t0 = performance.now();
  const text = String(input.message || '');
  const prev = input.slots || {};
  const L = detectLang(text, prev.lang || 'ko');
  const S = SAY[L];
  const now = new Date(Date.now() + 9 * 3600e3); // 제주 시각
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const done = o => ({ ...o, lang: L, engine: 'local', seconds: Math.round(performance.now() - t0) / 1000 });

  if (OFF.test(text) && !input.picked) return done({ type: 'ask', task: prev.task || 'run', reply: S.off, ask: [], slots: prev, counted: false, menu: true });

  // "달리기"라는 말이 없어도 거리나 동네와 시간대를 말했으면 코스를 찾는 말로 봐요 (예: "탑동에서 밤에 4km")
  const hint = () => { const g = understand(text, 'run', prev, [], now.getUTCHours()); return g.km || (g.area && g.time); };
  const task = detectTask(text, prev.task, input.picked) || (uncovered(text) || hint() ? 'run' : null);
  if (!task) return done({ type: 'ask', task: 'run', reply: S.help, ask: [], slots: prev, counted: false, menu: true });

  // 버튼으로 고른 말은 조건이 이미 정확히 들어 있어서, 글자를 다시 풀이하지 않아요
  const got = input.picked ? {} : understand(text, task, prev, input.lastAsk || [], now.getUTCHours());
  const slots = { ...prev, ...got, task, lang: L };
  if (input.picked && slots.kinds) delete slots.noFood;
  if (got.flight) delete slots.flightChoices;
  if (got.far) delete slots.area; // 앞에서 고른 동네가 있어도, 새로 말한 곳을 못 하면 다시 여쭤봐요
  else if (slots.area) { delete slots.far; delete slots.nearArea; }
  if (got.noFood) { if (!got.kinds) delete slots.kinds; }
  else if (got.kinds || got.dinner === 'none') delete slots.noFood;
  const spec = TASKS[task];
  const areaName = id => { const a = D.areas.find(x => x.id === id); return a ? a.name[L] || a.name.ko : ''; };
  const anyway = ANYWAY.test(text);

  // 활동: 가족이면 아이 나이, 가족이 아니면 아이·유모차는 묻지 않아요
  const required = [...spec.required, ...(task === 'activity' && slots.who === 'family' ? ['kid'] : [])];
  const missing = required.filter(k => slots[k] === undefined);
  const hard = spec.hard.filter(k => slots[k] === undefined);

  // 하던 과제에서 아무 조건도 알아듣지 못했으면, 짐작해서 같은 답을 다시 내지 않아요
  if (prev.task && !input.picked && !anyway && !Object.keys(got).length && !has(CUE[task], text))
    return done({ type: 'ask', task, reply: S.lost, slots, counted: false,
      ask: missing.length || hard.length ? spec.ask.filter(k => slots[k] === undefined && required.includes(k))
        : spec.ask.filter(k => !(k === 'party' && slots.dinner !== 'want') && !((k === 'kid' || k === 'stroller') && slots.who !== 'family')), edit: !missing.length });

  // 비행기 시각·노선은 몇 번이든 물어요
  if (hard.length) {
    const ask = [...hard, ...(input.asked < MAX_ASKS ? spec.ask.filter(k => !hard.includes(k) && slots[k] === undefined) : [])];
    const reply = (got.far ? S.far(slots.far, areaName(slots.nearArea)) + ' ' : '') + (slots.flightChoices && !slots.flight ? S.ampm(slots.flightChoices) : S.hard);
    return done({ type: 'ask', task, reply, ask, slots, counted: true });
  }
  if (missing.length && input.asked < MAX_ASKS && !anyway) {
    let ask = spec.ask.filter(k => slots[k] === undefined);
    if (task === 'run' && slots.dinner === 'none') ask = ask.filter(k => k !== 'party');
    if (task === 'activity' && slots.who && slots.who !== 'family') ask = ask.filter(k => k !== 'kid' && k !== 'stroller');
    return done({ type: 'ask', task, reply: got.far ? S.far(slots.far, areaName(slots.nearArea)) : S.ask[task], ask, slots, counted: true });
  }

  // 계획: 모르는 조건은 기본값으로 채우고 표시해요
  const defaults = {
    run: { area: 'jeju-city', km: 4, time: null, dinner: 'none' },
    checkout: { area: 'jeju-city', checkout: '11:00', km: 2.5, shoes: false },
    activity: { area: 'jeju-city', who: 'solo', wants: ['walk'], start: Math.min(Math.max(now.getUTCHours() + 1, 6), 20), hours: 2 }
  }[task];
  if (task === 'activity' && slots.who === 'family') defaults.kid = '4-7';
  if (slots.nearArea) defaults.area = slots.nearArea;
  const assumed = Object.keys(defaults).filter(k => slots[k] === undefined);
  for (const [k, v] of Object.entries(defaults)) if (slots[k] === undefined) slots[k] = v;
  const farNote = slots.far ? [`${slots.far}에는 스테이션이 없어서 가까운 편인 동네로 골랐어요`] : [];
  if (task === 'run' && !slots.time) slots.time = nowMin >= toMin(D.weather?.sunset || '18:00') ? 'night' : 'day';

  if (task === 'checkout') {
    const notes = slots.flight <= slots.checkout ? [`비행기 시각(${slots.flight})이 체크아웃(${slots.checkout})보다 빨라요. 시각을 다시 확인해 주세요`, ...farNote] : farNote;
    return done({ type: 'plan', task, reply: S.plan.checkout, slots, assumed, notes, weather: weatherOf(D, slots) });
  }
  if (task === 'activity') {
    if (slots.who === 'family') { if (slots.stroller === undefined) slots.stroller = slots.kid === '0-3'; }
    else { delete slots.kid; slots.stroller = false; }
    slots.sky = slots.sky || 'today';
    slots.split = slots.who === 'pair' && slots.wants.includes('run') && slots.wants.includes('walk');
    return done({ type: 'plan', task, reply: S.plan.activity, slots, assumed, notes: farNote });
  }
  const plan = runPlan(slots, assumed, D, L, S, nowMin);
  plan.notes.unshift(...farNote);
  return done(plan);
}

const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };

function weatherOf(D, slots) {
  const W = D.weather || {};
  return { windDir: W.windDir, windMs: { strong: 10, storm: 16 }[slots.sky] ?? W.windMs, said: ['strong', 'storm'].includes(slots.sky), rainChance: W.rainChance, rain: !!slots.rain || (W.rainChance ?? 0) >= D.rules.rainChance };
}

// 오늘 달릴 코스와 저녁: 편도 코스 화면(findRoutes)과 저녁 일정 화면(planEvening)과 같은 계산이에요
// AI가 모은 조건(a.slots)으로 코스와 저녁을 다시 골라요. AI는 조건만 알아듣고, 고르기는 늘 이 계산이 해요.
// prev는 이번 말을 하기 전의 조건이에요.
const ANYWAY = /알아서|아무거나|그냥\s?짜|you choose|anything|whatever|surprise me|隨便|幫我決定/i;
// 여행자가 그 조건을 말했다고 볼 수 있는 말. 이런 말이 없는데 AI가 값을 채웠으면 짐작한 거예요
const SAID = {
  km: /\d|킬로|키로|짧|길게|긴|멀리|보통|적당|가볍|편하|편한|조금|살짝|제대로|많이|천천|쉬운|쉽|short|long|easy|light|quick|far|medium|短|長|輕|一般|公里/i,
  time: /낮|밤|저녁|아침|새벽|오전|오후|점심|정오|노을|일몰|석양|일출|야간|야경|퇴근|지금|바로|\d\s?시|해\s?(가\s?)?(질|진|지|뜰|뜨)|day|night|morning|noon|evening|sun|now|am\b|pm\b|\d:\d|白天|晚|早|夜|下午|日落|日出|現在|點/i,
  dinner: /저녁|밥|먹|식사|맛집|식당|시장|카페|고기|국수|해산물|회\b|디저트|배고|dinner|eat|food|meal|restaurant|market|cafe|hungry|晚餐|吃|餐|市場|咖啡/i,
  party: /\d\s?(명|인|people)|혼자|나만|둘|셋|넷|다섯|여섯|여럿|같이|함께|우리|친구|커플|가족|부부|남편|아내|애인|아이|부모|엄마|아빠|이랑|하고\s|alone|solo|myself|two|three|four|we\b|us\b|friend|couple|family|wife|husband|partner|一個人|兩|三|四|朋友|家人|情侶|我們/i,
  flight: /\d|정오|자정|noon|midnight|[一二三四五六七八九十兩]點/i
};

// AI가 짐작해 넣은 조건을 빼고, 꼭 필요한 것이 비면 되묻게 해요. 이미 되물을 만큼 물었으면 기본값으로 표시만 해요
function dropGuesses(a, text, prev, S, opt) {
  const spec = TASKS[a.task];
  const guessed = Object.keys(SAID).filter(k => spec.ask.includes(k) && a.slots[k] !== undefined && prev[k] === undefined && !SAID[k].test(text));
  if (!guessed.length) return a;
  const isHard = k => spec.hard.includes(k);
  const slots = { ...a.slots };
  if (opt.asked >= MAX_ASKS || ANYWAY.test(text)) { // 비행기 시각은 이때도 짐작하지 않아요
    guessed.filter(isHard).forEach(k => delete slots[k]);
    const left = spec.hard.filter(k => slots[k] === undefined);
    if (left.length) return { ...a, type: 'ask', slots, ask: left, reply: S.hard, counted: true };
    return { ...a, assumed: [...new Set([...(a.assumed || []), ...guessed])] };
  }
  guessed.forEach(k => { delete slots[k]; if (k === 'dinner') delete slots.kinds; });
  const missing = spec.required.filter(k => slots[k] === undefined);
  if (a.type === 'plan' && !missing.length) return { ...a, slots: { ...a.slots }, assumed: [...new Set([...(a.assumed || []), ...guessed])] };
  const ask = spec.ask.filter(k => slots[k] === undefined && !(k === 'party' && slots.dinner === 'none'));
  return { ...a, type: 'ask', slots, ask, reply: spec.hard.some(k => missing.includes(k)) ? S.hard : S.ask[a.task], counted: true };
}

export function tidyAi(a, D, text, prev = {}, opt = {}) {
  const L = SAY[a.lang] ? a.lang : 'ko', S = SAY[L];
  const menu = reply => ({ ...a, type: 'ask', reply, ask: [], slots: prev, counted: false, menu: true });
  // 데이터 밖 이야기면 없다고 말하고, 할 수 있는 세 가지를 보여 줘요
  if (a.type === 'ask' && !opt.picked && OFF.test(text)) return menu(S.off);
  // 태풍·센 바람·비는 안전에 관한 말이라, AI가 놓쳐도 꼭 조건에 넣어요
  const sky = parseSky(text);
  if (sky) a.slots = { ...a.slots, sky, ...(sky === 'strong' ? {} : { rain: true }) };
  // 거리를 숫자로 말했으면 그 값을 써요. 날씨 때문에 줄이는 일은 계산이 이유와 함께 해요
  if (!opt.picked && a.task !== 'activity' && [...text.matchAll(/\d\s*(km|킬로|키로|公里)/gi)].length === 1) a.slots = { ...a.slots, km: parseKm(text) };
  if (!opt.picked) a = dropGuesses(a, text, prev, S, { asked: opt.asked || 0 });
  // 무엇을 원하는지 아직 모르면 코스로 넘겨짚지 않고 세 과제 중에 고르게 해요
  if (a.type === 'ask' && !prev.task && !sky && !detectTask(text) && !uncovered(text)
    && !Object.entries(a.slots).some(([k, v]) => !['task', 'lang', 'sky', 'rain', 'stroller', 'split'].includes(k) && v != null && v.length !== 0)) return menu(S.help);
  // "더 짧게/길게"를 AI가 거리에 반영하지 못했으면 한 단계 옮겨요
  const step = /더\s?(짧|가볍)|shorter|更短|短一點/i.test(text) ? -1 : /더\s?(길|멀리)|longer|更長|長一點/i.test(text) ? 1 : 0;
  const kms = [2.5, 4, 8], i = kms.indexOf(prev.km);
  if (step && i >= 0 && a.slots?.km === prev.km) a.slots = { ...a.slots, km: kms[Math.min(2, Math.max(0, i + step))] };
  // 이미 말한 조건인데 AI가 놓치고 다시 물으면, 여기서 채우고 묻지 않아요 (예: "둘이 저녁")
  if (a.type === 'ask' && a.task === 'run' && a.ask?.length) {
    const got = understand(text, 'run', prev, [], new Date(Date.now() + 9 * 3600e3).getUTCHours());
    const found = a.ask.filter(k => got[k] !== undefined);
    if (found.length) {
      a.slots = { ...a.slots, ...Object.fromEntries(found.map(k => [k, got[k]])) };
      a.ask = a.ask.filter(k => !found.includes(k));
      if (!a.ask.length && ['area', 'km', 'time'].every(k => a.slots[k] !== undefined)) a = { ...a, type: 'plan', slots: { dinner: 'none', ...a.slots } };
    }
  }
  // 태풍이면 저녁을 어떻게 할지 묻기 전에, 달리지 말라고 먼저 말해요
  if (a.type === 'ask' && a.task === 'run' && a.slots.sky === 'storm' && ['area', 'km', 'time'].every(k => a.slots[k] !== undefined))
    a = { ...a, type: 'plan', slots: { dinner: 'none', ...a.slots }, assumed: a.slots.dinner ? a.assumed : [...(a.assumed || []), 'dinner'] };
  if (a.type === 'plan') {
    if (a.task === 'run') return planFromSlots(a, D, text);
    if (S.plan[a.task]) a.reply = S.plan[a.task]; // 무엇을 골랐는지는 계산 결과 카드가 말해요
    return a;
  }
  // 스테이션이 없는 곳이면 가까운 편인 동네를 정해진 표로 권해요
  const far = a.ask?.includes('area') && !AREA.some(([, re]) => re.test(text)) && uncovered(text);
  if (far) {
    const area = D.areas.find(x => x.id === far.area);
    a.reply = S.far(far.name, area.name[L] || area.name.ko);
    a.slots = { ...a.slots, nearArea: far.area };
  }
  return a;
}

function planFromSlots(a, D, text) {
  const L = SAY[a.lang] ? a.lang : 'ko';
  const now = new Date(Date.now() + 9 * 3600e3); // 제주 시각
  const none = noFood(text), far = !AREA.some(([, re]) => re.test(text)) && uncovered(text);
  const plan = runPlan({ ...a.slots, noFood: none }, a.assumed || [], D, L, SAY[L], now.getUTCHours() * 60 + now.getUTCMinutes());
  if (far) plan.notes.unshift(`${far.name}에는 스테이션이 없어서 가까운 편인 동네로 골랐어요`);
  return { ...plan, slots: a.slots, lang: L, engine: a.engine, seconds: a.seconds };
}

function runPlan(slots, assumed, D, L, S, nowMin) {
  const W = D.weather || {}, weather = weatherOf(D, slots);
  const ask = { area: slots.area, km: slots.km, night: slots.time === 'night', lang: L,
    windFrom: windFromDeg(W.windDir), windMs: weather.windMs ?? 5, rain: weather.rain, rules: D.rules };
  const out = { type: 'plan', task: 'run', reply: S.plan.run, slots, assumed, course: null, dinner: [], notes: [], guide: '', weather };
  if (weatherState(ask).stop) { out.reply = S.stop; return out; }
  const r = findRoutes(D.stations, D.courses, ask)[0];
  if (!r) { out.notes.push('이 동네에 맞는 코스가 데이터에 없어요'); return out; }
  out.course = {
    courseId: r.c.id, km: r.c.km, upM: r.c.upM, toilets: r.c.toilets, minutes: r.minutes, lit: r.c.lit, via: r.c.via,
    reasons: routeReasons(r, ask), check: [...(r.c.check || []), ...(r.to.check || [])],
    from: { id: r.from.id, name: r.from.name, icon: r.from.icon, hours: r.from.hours },
    to: { id: r.to.id, name: r.to.name, icon: r.to.icon, hours: r.to.hours, showers: r.to.showers }
  };
  const guides = [routeGuide(r, ask)];
  if (slots.dinner === 'want') {
    // 달리기 시작: 밤이면 해 진 뒤, 낮이면 지금. 저녁은 17:30 이후로 잡아요
    const sunset = toMin(W.sunset || '18:00');
    const start = slots.time === 'night' ? Math.max(nowMin, sunset) : nowMin;
    const arrive = Math.max(start + 10 + r.minutes, 17 * 60 + 30);
    const dAsk = { station: r.to.id, arrive, want: slots.kinds?.[0], budget: 150, party: slots.party || 1, lang: L, rain: weather.rain };
    const ev = planEvening(r.to, D.places, dAsk);
    if (ev) {
      out.dinner = ev.stops.map((v, i) => ({ id: v.p.id, name: v.p.name, icon: v.p.icon, kind: v.p.kind, hours: v.p.hours,
        won: v.p.won, menu: v.p.menu, walkMin: v.walk, reasons: dinnerReasons(v, dAsk, i), check: v.p.check }));
      guides.push(dinnerGuide(r.to, ev, dAsk));
      if (slots.noFood) out.notes.push(`${slots.noFood} 가게나 메뉴는 제 데이터에 없어요. 대신 가까운 ${[...new Set(ev.stops.map(v => v.p.kind))].join(', ')} 가게를 골랐어요`);
      if (start + 10 + r.minutes < 17 * 60 + 30) out.notes.push('저녁 가게는 17:30에 씻고 나서는 것을 기준으로 골랐어요');
    } else out.notes.push('도착 스테이션 근처에서 지금 조건에 맞는 저녁 가게를 찾지 못했어요. 저녁 일정 다시 짜기로 골라 보세요');
  }
  out.guide = guides.join(L === 'zh' ? '' : ' ');
  return out;
}
