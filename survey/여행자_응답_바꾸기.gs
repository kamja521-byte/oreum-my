/**
 * [실습] 런스테이션 제주 설문 — 응답자 정보 문항 4개 추가 + 여행자 50명 가상 응답으로 바꾸기
 *
 * 쓰는 법
 * 1. 구글폼 편집 화면 오른쪽 위 ⋮ 메뉴 → "Apps Script"를 연다. (이 폼에 붙은 스크립트가 된다)
 * 2. 이 파일 내용을 전부 붙여 넣고 저장한다.
 * 3. 함수 목록에서 `replaceWithTravelers`를 고르고 "실행"을 누른다.
 *
 * 하는 일
 * - 11~14번 문항(동행, 나이대, 이동 수단, 사는 곳)이 없으면 폼 끝에 추가한다. (있으면 그대로 쓴다)
 * - 폼의 기존 응답을 모두 지우고, 연결된 응답 시트의 기존 응답 줄도 지운다.
 * - 20대 커플, 혼자 온 러너, 가족, 외국인, 중장년 부부를 섞은 여행자 50명의 가상 응답을 제출한다.
 *
 * 주의
 * - 50명은 실제 사람이 아니라 지어낸 **가상 응답**이다. 실제 설문 결과로 쓰면 안 된다.
 * - 난수 씨앗(SEED)이 고정이라 다시 실행해도 같은 50명이 만들어진다.
 */

const FORM_ID = '1Vcp0u2NJ6i8EPKuvxspuLn1vw4gLSd0FDg83J2dhuw8'; // [실습] 폼 (폼에 붙은 스크립트면 안 써도 된다)
const SEED = 20261217;
const 응답_수 = 50;

// ── 1~10번 보기 (docs/설문지.md) ───────────────────────────
const Q1 = ['거의 안 한다', '한 달에 1~3번', '일주일에 1~2번', '일주일에 3번 이상'];
const Q2 = ['해 봤다', '하고 싶었지만 못 했다', '생각해 본 적 없다', '아직 제주에 가 본 적 없다'];
const Q3 = [
  '운동복과 운동화를 챙겨 가기 번거롭다', '운동 후 씻을 곳이 없다', '체크아웃 후나 이동 중에 짐을 맡길 곳이 없다',
  '어디서 달리거나 걸어야 할지 모르겠다', '날씨와 바람이 걱정된다', '혼자 하기 불안하다', '여행 일정이 빠듯하다',
];
const Q6 = ['1만 원 미만', '1만 원 ~ 1만 5천 원', '1만 5천 원 ~ 2만 원', '2만 원 이상', '돈을 내고 쓰지는 않겠다'];
const Q7 = [
  '그날 바람을 등지고 달리도록 출발지와 도착지를 정해 주는 코스', '비, 폭염, 강풍이 오면 코스나 일정을 바꿔 주는 기능',
  '내 체력에 맞춘 거리와 난이도', '운동 후 갈 맛집, 카페, 관광지까지 이어 주는 일정',
  '출발지에 맡긴 짐을 도착지로 옮겨 주는 기능', '일출, 일몰, 억새·유채꽃 시기에 맞춘 코스',
];
const Q8 = ['꼭 공유할 것 같다', '마음에 들면 공유할 것 같다', '저장만 하고 공유는 안 할 것 같다', '관심 없다'];
const Q9 = [
  '러닝', '걷기·하이킹 (올레길, 오름, 한라산)', '자전거 (환상자전거길)',
  '해양 활동 (서핑, 스노클링, 패들보드, 카약)', '회복과 휴식 (요가, 사우나, 마사지)',
];

// ── 새로 넣는 응답자 정보 문항 ──────────────────────────────
const Q11 = ['혼자', '연인·배우자와 둘이', '친구와', '가족 (아이와 함께)', '가족 (부모님과 함께)', '단체·회사 동료와'];
const Q12 = ['10대', '20대', '30대', '40대', '50대', '60대 이상'];
const Q13 = ['렌터카', '버스 등 대중교통', '택시', '자전거·전기자전거', '걸어서'];
const Q14 = ['제주 밖 국내', '제주', '해외'];
const 새_문항 = [
  [11, '11. 이번 제주 여행은 누구와 함께하나요?', Q11],
  [12, '12. 나이대는 어떻게 되세요?', Q12],
  [13, '13. 제주에서 주로 어떻게 이동하나요?', Q13],
  [14, '14. 어디에 살고 계세요?', Q14],
];

// ── 여행자 유형별 답 확률 (유형은 응답을 만들 때만 쓰고, 폼에는 남지 않는다) ──
const 유형 = {
  '20대 커플': {
    비율: 0.24,
    q11: [0, 1, 0, 0, 0, 0], q12: [0, 0.8, 0.2, 0, 0, 0], q13: [0.6, 0, 0.15, 0.25, 0], q14: [1, 0, 0],
    q1: [0.2, 0.4, 0.3, 0.1], q2: [0.2, 0.5, 0.3, 0], q3: [0.6, 0.6, 0.5, 0.4, 0.4, 0.1, 0.5],
    q5: [0, 0.1, 0.25, 0.35, 0.3], q6: [0.2, 0.45, 0.25, 0.05, 0.05], q7: [1.5, 1, 1, 3, 1, 3.5],
    q8: [0.35, 0.5, 0.1, 0.05], q9: [0.6, 0.6, 0.5, 0.6, 0.4],
    q10: ['둘이 같이 달릴 수 있는 커플 코스가 있으면 좋겠어요', '달리고 나서 사진 찍기 좋은 카페로 바로 이어지면 좋겠어요',
          '자전거랑 러닝을 섞은 코스도 있으면 좋겠어요', '일몰 시간에 맞춰 끝나는 코스면 데이트로 딱이에요'],
  },
  '혼자 온 러너': {
    비율: 0.24,
    q11: [1, 0, 0, 0, 0, 0], q12: [0, 0.4, 0.45, 0.15, 0, 0], q13: [0, 0.6, 0, 0.2, 0.2], q14: [0.85, 0.15, 0],
    q1: [0, 0.15, 0.4, 0.45], q2: [0.3, 0.6, 0.1, 0], q3: [0.75, 0.8, 0.75, 0.5, 0.3, 0.45, 0.2],
    q5: [0, 0.05, 0.15, 0.4, 0.4], q6: [0.1, 0.4, 0.35, 0.15, 0], q7: [3, 1.5, 2, 1, 3, 1],
    q8: [0.15, 0.45, 0.3, 0.1], q9: [0.95, 0.5, 0.3, 0.2, 0.4],
    q10: ['버스로 다녀서 짐 맡길 곳이 정말 필요해요', '혼자 달리는 사람끼리 시간 맞춰 같이 뛰면 좋겠어요',
          '샤워만 따로 이용할 수 있는 곳이 있으면 좋겠어요', '체크아웃 후 캐리어 맡기고 달릴 수 있으면 좋겠어요'],
  },
  '가족': {
    비율: 0.24,
    q11: [0, 0, 0, 0.7, 0.3, 0], q12: [0, 0, 0.45, 0.45, 0.1, 0], q13: [0.95, 0, 0.05, 0, 0], q14: [1, 0, 0],
    q1: [0.3, 0.45, 0.2, 0.05], q2: [0.1, 0.35, 0.5, 0.05], q3: [0.5, 0.4, 0.3, 0.5, 0.6, 0.1, 0.75],
    q5: [0.1, 0.25, 0.35, 0.2, 0.1], q6: [0.35, 0.35, 0.1, 0, 0.2], q7: [1, 3, 1.5, 2.5, 0.5, 1],
    q8: [0.05, 0.3, 0.45, 0.2], q9: [0.2, 0.8, 0.5, 0.6, 0.5],
    q10: ['아이랑 같이 걸을 수 있는 짧은 코스가 있으면 좋겠어요', '유모차로 갈 수 있는 길인지 알려 주면 좋겠어요',
          '부모님 모시고 가기 좋은 평평한 산책길을 알려 주세요', '아이가 노는 동안 부모가 번갈아 달릴 수 있으면 좋겠어요'],
  },
  '외국인': {
    비율: 0.16,
    q11: [0.5, 0.15, 0.35, 0, 0, 0], q12: [0, 0.55, 0.35, 0.1, 0, 0], q13: [0, 0.5, 0.35, 0, 0.15], q14: [0, 0, 1],
    q1: [0.05, 0.25, 0.35, 0.35], q2: [0.2, 0.3, 0.2, 0.3], q3: [0.4, 0.5, 0.6, 0.8, 0.4, 0.5, 0.2],
    q5: [0, 0.1, 0.2, 0.4, 0.3], q6: [0.05, 0.3, 0.4, 0.2, 0.05], q7: [2, 2, 1.5, 2.5, 2, 1],
    q8: [0.3, 0.5, 0.15, 0.05], q9: [0.7, 0.6, 0.3, 0.6, 0.3],
    q10: ['English route guides would help a lot', 'A place to store my luggage after checkout',
          'Group runs with locals would be great', 'Hard to know which trails are safe at night'],
  },
  '중장년 부부': {
    비율: 0.12,
    q11: [0, 0.6, 0.4, 0, 0, 0], q12: [0, 0, 0, 0, 0.6, 0.4], q13: [0.7, 0.3, 0, 0, 0], q14: [0.8, 0.2, 0],
    q1: [0.2, 0.35, 0.3, 0.15], q2: [0.3, 0.3, 0.4, 0], q3: [0.3, 0.4, 0.3, 0.5, 0.6, 0.2, 0.3],
    q5: [0.15, 0.3, 0.3, 0.2, 0.05], q6: [0.3, 0.35, 0.1, 0, 0.25], q7: [1, 3, 3, 1.5, 1, 1.5],
    q8: [0.05, 0.2, 0.35, 0.4], q9: [0.1, 0.95, 0.3, 0.2, 0.6],
    q10: ['오름 걷기 후에 쉴 수 있는 곳이 있으면 좋겠어요', '무릎에 무리가 덜 가는 길을 알려 주면 좋겠어요'],
  },
};

// ── 실행 ────────────────────────────────────────────────
function replaceWithTravelers() {
  const form = FormApp.getActiveForm() || FormApp.openById(FORM_ID);

  // 1) 11~14번 문항이 없으면 추가
  새_문항.forEach(function (q) {
    if (!findItem(form, q[0])) {
      form.addMultipleChoiceItem().setTitle(q[1]).setChoiceValues(q[2]).setRequired(true);
    }
  });

  const it = {};
  for (let n = 1; n <= 14; n++) {
    const item = findItem(form, n);
    if (!item) throw new Error(n + '번 문항을 폼에서 찾지 못했어요. 문항 제목이 "' + n + '. "으로 시작해야 해요.');
    it[n] = item;
  }
  const mc = function (n) { return it[n].asMultipleChoiceItem(); };
  const cb = function (n) { return it[n].asCheckboxItem(); };

  // 2) 기존 응답 지우기 (폼 + 응답 시트)
  const before = form.getResponses().length;
  form.deleteAllResponses();
  let sheetRowsDeleted = 0;
  if (form.getDestinationType() === FormApp.DestinationType.SPREADSHEET) {
    const ss = SpreadsheetApp.openById(form.getDestinationId());
    const sheet = ss.getSheets().filter(function (s) { return s.getFormUrl && s.getFormUrl(); })[0];
    if (sheet && sheet.getLastRow() > 1) {
      sheetRowsDeleted = sheet.getLastRow() - 1;
      sheet.deleteRows(2, sheetRowsDeleted);
    }
  }

  // 3) 여행자 50명 응답 제출
  const rand = mulberry32(SEED);
  const 이름 = Object.keys(유형);
  const 비율 = 이름.map(function (k) { return 유형[k].비율; });
  const 인원 = {};

  for (let i = 0; i < 응답_수; i++) {
    const k = 이름[pick(rand, 비율)];
    const g = 유형[k];
    인원[k] = (인원[k] || 0) + 1;

    const q3 = pickEach(rand, g.q3);
    const q4 = q3[pick(rand, q3.map(function (j) { return g.q3[j]; }))];
    const q7 = pickWithout(rand, g.q7, rand() < 0.7 ? 2 : 1);
    const q9 = pickEach(rand, g.q9);

    const r = form.createResponse();
    r.withItemResponse(mc(1).createResponse(Q1[pick(rand, g.q1)]));
    r.withItemResponse(mc(2).createResponse(Q2[pick(rand, g.q2)]));
    r.withItemResponse(cb(3).createResponse(q3.map(function (j) { return Q3[j]; })));
    r.withItemResponse(mc(4).createResponse(Q3[q4]));
    r.withItemResponse(it[5].asScaleItem().createResponse(pick(rand, g.q5) + 1));
    r.withItemResponse(mc(6).createResponse(Q6[pick(rand, g.q6)]));
    r.withItemResponse(cb(7).createResponse(q7.map(function (j) { return Q7[j]; })));
    r.withItemResponse(mc(8).createResponse(Q8[pick(rand, g.q8)]));
    r.withItemResponse(cb(9).createResponse(q9.map(function (j) { return Q9[j]; })));
    if (rand() < 0.5) {
      r.withItemResponse(it[10].asParagraphTextItem().createResponse(g.q10[Math.floor(rand() * g.q10.length)]));
    }
    r.withItemResponse(mc(11).createResponse(Q11[pick(rand, g.q11)]));
    r.withItemResponse(mc(12).createResponse(Q12[pick(rand, g.q12)]));
    r.withItemResponse(mc(13).createResponse(Q13[pick(rand, g.q13)]));
    r.withItemResponse(mc(14).createResponse(Q14[pick(rand, g.q14)]));
    r.submit();
  }

  Logger.log('지운 기존 응답: 폼 ' + before + '개, 시트 ' + sheetRowsDeleted + '줄');
  Logger.log('만든 여행자 유형: ' + JSON.stringify(인원));
  Logger.log('제출한 응답 수: ' + form.getResponses().length);
  if (form.getDestinationType() === FormApp.DestinationType.SPREADSHEET) {
    Logger.log('엑셀 다운로드: https://docs.google.com/spreadsheets/d/' + form.getDestinationId() + '/export?format=xlsx');
  }
}

// ── 도우미 ──────────────────────────────────────────────
function findItem(form, n) {
  const items = form.getItems();
  for (let i = 0; i < items.length; i++) {
    if (items[i].getTitle().indexOf(n + '.') === 0) return items[i];
  }
  return null;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function pick(rand, weights) {
  const total = weights.reduce(function (s, w) { return s + w; }, 0);
  let x = rand() * total;
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i];
    if (x < 0) return i;
  }
  return weights.length - 1;
}

function pickEach(rand, probs) {
  const out = [];
  probs.forEach(function (p, i) { if (rand() < p) out.push(i); });
  if (out.length === 0) out.push(probs.indexOf(Math.max.apply(null, probs)));
  return out;
}

function pickWithout(rand, weights, count) {
  const w = weights.slice();
  const out = [];
  for (let k = 0; k < count; k++) {
    const i = pick(rand, w);
    out.push(i);
    w[i] = 0;
  }
  return out.sort(function (a, b) { return a - b; });
}
