// 대화에서 맞는 결과가 없을 때: 지어내지 않고, 같은 계산 코드로 "이렇게 바꾸면 되는" 가까운 대안을 찾아요.
// 여기서 찾은 대안은 모두 data/로 다시 계산해서 실제로 되는 것만 보여 줘요. AI가 답해도, 브라우저가 답해도 똑같이 써요.
// 대안 하나 = { t: 설명, go: 버튼 글자, say: 대화에 보낼 말, slots: 바꿀 조건 }. go가 없으면 설명만 보여 줘요.

import { makePlan } from './trip.js';
import { plan as activityPlan } from './activity.js';
import { walkMin } from './dinner.js';

const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const hourText = h => `${h >= 12 ? '오후' : '오전'} ${((Math.floor(h) + 11) % 12) + 1}시${h % 1 ? ' 반' : ''}`;

// 받침에 맞는 조사: ro('애월·한림') → '애월·한림으로', eul('천지연폭포 산책') → '천지연폭포 산책을'
const jong = s => { const c = s.charCodeAt(s.length - 1) - 0xAC00; return c >= 0 && c < 11172 ? c % 28 : 0; };
export const ro = s => s + (jong(s) && jong(s) !== 8 ? '으로' : '로');
export const eul = s => s + (jong(s) ? '을' : '를');

// 체크아웃 날: 시간 안에 되는 계획이 없을 때. ask는 makePlan에 넣은 조건 그대로예요
export function checkoutAlts(ask, { stations, courses, trip }) {
  const out = [], T = trip.times;
  const works = more => makePlan(stations, courses, trip, { ...ask, ...more });

  // 더 일찍 나오면 되는지 30분씩 당겨 봐요 (7시까지)
  for (let c = ask.checkout - 30; c >= 7 * 60; c -= 30) {
    if (!works({ checkout: c })) continue;
    out.push({ t: `체크아웃을 ${hm(c)}에 하면 달리고 갈 수 있어요.`, go: `${hm(c)} 체크아웃으로 다시 짜기`, say: `체크아웃을 ${hm(c)}로 바꿔서 다시 짜 주세요`, slots: { checkout: hm(c) } });
    break;
  }
  // 달리지 않고 씻기만 하고 가면 되는지: 이 동네에서 공항에 가장 일찍 닿는 스테이션 (버스 먼저)
  const deadline = ask.flight - T.airportBeforeMin[ask.flightType];
  const washes = stations.filter(s => s.area === ask.area).flatMap(s => {
    const [o, c] = s.hours.split('~').map(toMin), go = trip.toAirport[s.id];
    const end = Math.max(ask.checkout + T.toStartMin, o) + T.showerMin;
    return end > c ? [] : [['버스', go.busMin], ['택시', go.taxiMin]].map(([by, min]) => ({ s, by, end, arrive: end + min }));
  }).filter(x => x.arrive <= deadline).sort((a, b) => (a.by === '택시') - (b.by === '택시') || a.arrive - b.arrive);
  if (washes[0]) {
    const w = washes[0];
    out.push({ t: `달리기를 빼면 돼요. ${w.s.name.ko}에서 ${hm(w.end)}까지 씻고 ${w.by}로 ${hm(w.arrive)}쯤 공항에 닿아요. 공항에는 ${hm(deadline)}까지 가야 해요.` });
  } else out.push({ t: '이 동네에서는 달리지 않고 씻기만 해도 공항 시간이 모자라요. 바로 공항으로 가는 것이 안전해요.' });
  // 몇 시 비행기부터 되는지 (비행기 시각은 바꾸기 어려우니 버튼 없이 알려만 줘요)
  for (let f = Math.ceil((ask.flight + 1) / 30) * 30; f <= 23 * 60; f += 30) {
    if (works({ flight: f })) { out.push({ t: `이 체크아웃 시각이면 ${hm(f)} 비행기부터 달리고 갈 수 있어요.` }); break; }
  }
  return out;
}

// 활동: 조건에 맞는 활동이 하나도 없을 때. q는 activityPlan에 넣은 조건, D는 활동 데이터예요
export function activityAlts(q, D) {
  const out = [];
  const add = (more, when, go, say) => {
    const p = activityPlan(D, { ...q, ...more }).picks[0];
    if (p) out.push({ t: `${when} ${eul(p.name)} 할 수 있어요.`, go, say, slots: more });
    return !!p;
  };
  for (const h of [2, 3, 4]) if (h > q.hours && add({ hours: h }, `${h}시간을 쓰면`, `${h}시간으로 늘리기`, `쓸 시간을 ${h}시간으로 늘려 주세요`)) break;
  for (let s = Math.min(Math.ceil(q.start) - 1, 18); s >= 9; s--) if (add({ start: s }, `${hourText(s)}에 나서면`, `${hourText(s)}에 나서기`, `${hourText(s)}에 나설게요`)) break;
  if (!out.length) for (const a of D.areas) if (a.id !== q.area && add({ area: a.id }, `${a.name.ko}에서는`, `${ro(a.name.ko)} 바꾸기`, `${ro(a.name.ko)} 바꿔 주세요`)) break;
  return out;
}

// 저녁: 원한 종류를 못 넣었을 때, 같은 동네에서 가장 가까운 그 종류 가게와 못 고른 까닭
export function dinnerAlts(a, { stations, places }) {
  const to = a.course && stations.find(s => s.id === a.course.to.id);
  if (!to || a.slots.dinner !== 'want') return [];
  const rain = !!a.weather?.rain, limit = rain ? 10 : 15, party = a.slots.party || 1;
  return (a.slots.kinds || []).filter(k => !a.dinner?.some(d => d.kind === k)).map(k => {
    const p = places.filter(x => x.area === to.area && x.kind === k).sort((x, y) => walkMin(to, x) - walkMin(to, y))[0];
    if (!p) return { t: `${k} 가게는 이 동네 데이터에 없어요.` };
    const min = walkMin(to, p);
    const why = min > limit ? `도착 스테이션에서 걸어서 ${min}분이라 일정에 넣지 않았어요`
      : rain && p.outdoor ? '지붕 없는 자리라 비 오는 날엔 뺐어요'
      : party === 1 && !p.soloOk ? '2인분부터 주문받아서 혼자라면 어려워요'
      : party >= 3 && !p.groupOk ? '자리가 좁아 여럿이 앉기 어려워요'
      : `일정 시간과 영업시간(${p.hours})이 맞지 않았어요`;
    return { t: `${k} 가운데 가장 가까운 곳은 '${p.name.ko}'${jong(p.name.ko) ? '이에요' : '예요'}. ${why}.` };
  });
}

// 데이터에 스테이션이 없는 곳. 가까운 편인 동네를 대신 권해요 [찾는 말, 이름, 대신 권할 동네]
const UNCOVERED = [
  [/성산|섭지코지|일출봉|seongsan|城山/i, '성산', 'seogwipo'],
  [/우도(?!\s?땅콩)|\budo\b|牛島/i, '우도', 'jeju-city'],
  [/표선|남원|pyoseon|表善/i, '표선·남원', 'seogwipo'],
  [/중문|색달|jungmun|中文觀光/i, '중문', 'seogwipo'],
  [/안덕|산방산|송악산|대정|모슬포|가파도|마라도|moseulpo|sanbangsan/i, '안덕·대정', 'seogwipo'],
  [/함덕|조천|김녕|hamdeok|gimnyeong|咸德/i, '함덕·김녕', 'jeju-city'],
  [/월정리?|세화|구좌|평대|woljeong|sehwa|月汀/i, '구좌(월정·세화)', 'jeju-city'],
  [/신창|고산|차귀도|수월봉|한경|sinchang/i, '한경', 'aewol'],
  [/한라산|성판악|어리목|1100고지|hallasan|漢拏山/i, '한라산', 'jeju-city']
];
export const uncovered = t => { const x = UNCOVERED.find(([re]) => re.test(t)); return x ? { name: x[1], area: x[2] } : null; };

// 가게 데이터에 없는 음식 (데이터에는 시장·해산물·고기·국수·카페·가벼운 식사만 있어요)
const NO_FOOD = [
  [/피자|pizza|披薩/i, '피자'], [/파스타|양식|스테이크|pasta|steak|義大利麵|牛排/i, '양식'], [/햄버거|버거|burger|漢堡/i, '햄버거'],
  [/치킨|fried chicken|炸雞/i, '치킨'], [/초밥|스시|라멘|일식|돈가스|sushi|壽司|日式/i, '일식'], [/짜장|짬뽕|중식|중국집|中餐/i, '중식'],
  [/술집|맥주|막걸리|와인|\bbars?\b|\bbeer\b|\bwine\b|酒吧|啤酒/i, '술집'], [/비건|채식|vegan|vegetarian|素食/i, '채식'], [/할랄|halal|清真/i, '할랄']
];
export const noFood = t => NO_FOOD.find(([re]) => re.test(t))?.[1] || null;
