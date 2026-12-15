/**
 * 런스테이션 제주 설문 — 구글폼 만들기 + 실습용 가상 응답 50개 자동 제출
 *
 * 쓰는 법
 * 1. https://script.google.com 에서 "새 프로젝트"를 만든다.
 * 2. 이 파일 내용을 전부 붙여 넣고 저장한다.
 * 3. 위쪽 함수 목록에서 `makeSurvey`를 고르고 "실행"을 누른다.
 *    (처음 한 번은 구글 계정 권한 허용 창이 뜬다. 내 계정에 폼과 시트를 만드는 권한이다.)
 * 4. 아래 "실행 로그"에 폼 주소, 응답 시트 주소, 엑셀 다운로드 주소가 나온다.
 *
 * 주의
 * - 응답 50개는 실제 사람이 아니라 docs/페르소나.md의 예상 그룹(A~D)을 바탕으로
 *   지어낸 **가상 응답**이다. 실제 설문 결과로 쓰면 안 된다.
 * - 그래서 폼 제목에 [실습]을 붙였다. 실제 설문은 새 폼으로 따로 받는다.
 * - 난수 씨앗(SEED)이 고정이라 다시 실행해도 같은 50개 응답이 만들어진다.
 */

const SEED = 20261216;
const 응답_수 = 50;

// ── 문항 보기 ─────────────────────────────────────────────
const Q1 = ['거의 안 한다', '한 달에 1~3번', '일주일에 1~2번', '일주일에 3번 이상'];
const Q2 = ['해 봤다', '하고 싶었지만 못 했다', '생각해 본 적 없다', '아직 제주에 가 본 적 없다'];
const Q3 = [
  '운동복과 운동화를 챙겨 가기 번거롭다',
  '운동 후 씻을 곳이 없다',
  '체크아웃 후나 이동 중에 짐을 맡길 곳이 없다',
  '어디서 달리거나 걸어야 할지 모르겠다',
  '날씨와 바람이 걱정된다',
  '혼자 하기 불안하다',
  '여행 일정이 빠듯하다',
];
const Q6 = ['1만 원 미만', '1만 원 ~ 1만 5천 원', '1만 5천 원 ~ 2만 원', '2만 원 이상', '돈을 내고 쓰지는 않겠다'];
const Q7 = [
  '그날 바람을 등지고 달리도록 출발지와 도착지를 정해 주는 코스',
  '비, 폭염, 강풍이 오면 코스나 일정을 바꿔 주는 기능',
  '내 체력에 맞춘 거리와 난이도',
  '운동 후 갈 맛집, 카페, 관광지까지 이어 주는 일정',
  '출발지에 맡긴 짐을 도착지로 옮겨 주는 기능',
  '일출, 일몰, 억새·유채꽃 시기에 맞춘 코스',
];
const Q8 = ['꼭 공유할 것 같다', '마음에 들면 공유할 것 같다', '저장만 하고 공유는 안 할 것 같다', '관심 없다'];
const Q9 = [
  '러닝',
  '걷기·하이킹 (올레길, 오름, 한라산)',
  '자전거 (환상자전거길)',
  '해양 활동 (서핑, 스노클링, 패들보드, 카약)',
  '회복과 휴식 (요가, 사우나, 마사지)',
];

// ── 가상 응답을 만드는 그룹별 확률 (docs/페르소나.md의 A~D 그룹) ──
const 그룹 = {
  A: { // 짐 때문에 포기한 러너
    비율: 0.35,
    q1: [0, 0, 0.5, 0.5],
    q2: [0.2, 0.7, 0.1, 0],
    q3: [0.8, 0.85, 0.75, 0.3, 0.3, 0.1, 0.4],
    q5: [0, 0.05, 0.15, 0.4, 0.4],
    q6: [0.1, 0.45, 0.35, 0.1, 0],
    q7: [3, 1.5, 1, 1.5, 3, 1],
    q8: [0.2, 0.45, 0.3, 0.05],
    q9: [0.95, 0.5, 0.3, 0.3, 0.5],
    q10: [
      '체크아웃 후 캐리어 맡기고 달릴 수 있으면 좋겠어요',
      '해안도로 러닝 후 바로 씻을 곳이 제일 필요해요',
      '운동화 대여가 사이즈별로 있으면 짐이 확 줄 것 같아요',
      '공항 근처에서도 짐 맡기고 짧게 달릴 수 있으면 좋겠어요',
    ],
  },
  B: { // 혼자가 불안한 입문자
    비율: 0.30,
    q1: [0.4, 0.6, 0, 0],
    q2: [0, 0.3, 0.5, 0.2],
    q3: [0.3, 0.3, 0.3, 0.75, 0.6, 0.7, 0.3],
    q5: [0.05, 0.15, 0.35, 0.3, 0.15],
    q6: [0.3, 0.4, 0.15, 0, 0.15],
    q7: [1.5, 2, 3.5, 1.5, 0.5, 1],
    q8: [0.05, 0.35, 0.4, 0.2],
    q9: [0.6, 0.7, 0.3, 0.3, 0.6],
    q10: [
      '같이 달릴 사람을 연결해 주면 덜 무서울 것 같아요',
      '초보도 걸을 수 있는 짧은 코스가 있으면 좋겠어요',
      '밤에 달려도 안전한 길인지 알려 주면 좋겠어요',
    ],
  },
  C: { // 기록하고 나누는 여행자
    비율: 0.15,
    q1: [0, 0.3, 0.5, 0.2],
    q2: [0.4, 0.4, 0.2, 0],
    q3: [0.4, 0.5, 0.4, 0.4, 0.5, 0.3, 0.4],
    q5: [0, 0.1, 0.3, 0.35, 0.25],
    q6: [0.15, 0.4, 0.3, 0.1, 0.05],
    q7: [1.5, 1, 1, 2, 0.5, 4],
    q8: [0.55, 0.4, 0.05, 0],
    q9: [0.8, 0.6, 0.4, 0.5, 0.3],
    q10: [
      '일출 시간에 맞춰 출발하는 코스가 있으면 꼭 해 보고 싶어요',
      '러닝 카드에 그날 날씨랑 바람 방향도 넣어 주세요',
      '사진 찍기 좋은 곳을 코스 중간에 알려 주면 좋겠어요',
    ],
  },
  D: { // 러닝보다 오름과 바다
    비율: 0.20,
    q1: [0.2, 0.4, 0.3, 0.1],
    q2: [0.3, 0.2, 0.4, 0.1],
    q3: [0.2, 0.3, 0.3, 0.4, 0.5, 0.2, 0.5],
    q5: [0.15, 0.3, 0.3, 0.2, 0.05],
    q6: [0.3, 0.25, 0.1, 0, 0.35],
    q7: [1, 2, 1, 3, 1, 2],
    q8: [0.05, 0.25, 0.4, 0.3],
    q9: [0, 0.85, 0.35, 0.8, 0.4],
    q10: [
      '서핑 끝나고 씻을 곳이 늘 부족해요',
      '오름 입구에 짐 맡길 곳이 있으면 좋겠어요',
      '달리기 말고 오름 걷기 코스도 짜 주면 좋겠어요',
    ],
  },
};

// ── 실행 ────────────────────────────────────────────────
function makeSurvey() {
  const form = FormApp.create('[실습] 런스테이션 제주 사용자 설문');
  form.setDescription(
    '제주 여행 중 운동에 대해 여쭤보는 짧은 설문이에요. 약 3분이면 끝나요.\n' +
    '답변은 서비스 기획에만 쓰이며, 이름이나 연락처는 묻지 않아요.\n\n' +
    '※ 실습용 폼입니다. 응답 50개는 자동으로 만든 가상 응답이에요.'
  );
  form.setConfirmationMessage('응답해 주셔서 감사합니다. 제주에서 가볍게 달리는 날을 만들어 볼게요.');

  const i1 = form.addMultipleChoiceItem().setTitle('1. 평소에 얼마나 자주 운동하세요?')
    .setChoiceValues(Q1).setRequired(true);
  const i2 = form.addMultipleChoiceItem().setTitle('2. 제주 여행에서 운동해 본 적이 있나요?')
    .setChoiceValues(Q2).setRequired(true);
  const i3 = form.addCheckboxItem().setTitle('3. 여행 중 운동을 망설이게 하는 이유를 모두 골라 주세요.')
    .setChoiceValues(Q3).showOtherOption(true).setRequired(true);
  const i4 = form.addMultipleChoiceItem().setTitle('4. 위 이유 중 가장 큰 걸림돌 하나는 무엇인가요?')
    .setHelpText('3번에서 고른 것 중 하나를 골라 주세요.')
    .setChoiceValues(Q3.concat(['기타'])).setRequired(true);
  const i5 = form.addScaleItem().setTitle('5. 이런 서비스가 있다면 써 보고 싶나요?')
    .setHelpText('제주 곳곳의 카페에 짐을 맡기고 운동화를 빌려 달린 뒤, 도착한 카페에서 샤워하고 라떼를 마시는 서비스')
    .setBounds(1, 5).setLabels('전혀 아니다', '꼭 써 보고 싶다').setRequired(true);
  const i6 = form.addMultipleChoiceItem().setTitle('6. 샤워, 짐 보관, 음료 한 잔이 포함된 1회 이용권이라면 얼마까지 낼 수 있나요?')
    .setChoiceValues(Q6).setRequired(true);
  const i7 = form.addCheckboxItem().setTitle('7. AI가 일정을 짜 준다면 어떤 기능이 가장 끌리나요? (최대 2개)')
    .setChoiceValues(Q7).setRequired(true)
    .setValidation(FormApp.createCheckboxValidation().requireSelectAtMost(2).build());
  const i8 = form.addMultipleChoiceItem().setTitle('8. 달린 길이 제주 지도 위에 그려진 카드로 만들어진다면 SNS에 공유할 것 같나요?')
    .setChoiceValues(Q8).setRequired(true);
  const i9 = form.addCheckboxItem().setTitle('9. 제주에서 해 보고 싶은 활동을 모두 골라 주세요.')
    .setChoiceValues(Q9).showOtherOption(true).setRequired(true);
  const i10 = form.addParagraphTextItem()
    .setTitle('10. 제주에서 운동하거나 몸을 움직일 때 "이런 게 있으면 좋겠다" 싶은 것이 있다면 자유롭게 적어 주세요.');

  const ss = SpreadsheetApp.create('[실습] 런스테이션 제주 설문 응답');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());

  const rand = mulberry32(SEED);
  const 그룹이름 = Object.keys(그룹);
  const 그룹비율 = 그룹이름.map(function (k) { return 그룹[k].비율; });

  for (let n = 0; n < 응답_수; n++) {
    const g = 그룹[그룹이름[pick(rand, 그룹비율)]];

    const q3 = pickEach(rand, g.q3);
    const q4 = q3[pick(rand, q3.map(function (i) { return g.q3[i]; }))];
    const q7 = pickWithout(rand, g.q7, rand() < 0.7 ? 2 : 1);
    const q9 = pickEach(rand, g.q9);

    const r = form.createResponse();
    r.withItemResponse(i1.createResponse(Q1[pick(rand, g.q1)]));
    r.withItemResponse(i2.createResponse(Q2[pick(rand, g.q2)]));
    r.withItemResponse(i3.createResponse(q3.map(function (i) { return Q3[i]; })));
    r.withItemResponse(i4.createResponse(Q3[q4]));
    r.withItemResponse(i5.createResponse(pick(rand, g.q5) + 1));
    r.withItemResponse(i6.createResponse(Q6[pick(rand, g.q6)]));
    r.withItemResponse(i7.createResponse(q7.map(function (i) { return Q7[i]; })));
    r.withItemResponse(i8.createResponse(Q8[pick(rand, g.q8)]));
    r.withItemResponse(i9.createResponse(q9.map(function (i) { return Q9[i]; })));
    if (rand() < 0.4) {
      r.withItemResponse(i10.createResponse(g.q10[Math.floor(rand() * g.q10.length)]));
    }
    r.submit();
  }

  Logger.log('폼 수정 주소:   ' + form.getEditUrl());
  Logger.log('폼 응답 주소:   ' + form.getPublishedUrl());
  Logger.log('응답 시트 주소: ' + ss.getUrl());
  Logger.log('엑셀 다운로드: https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx');
  Logger.log('제출한 응답 수: ' + form.getResponses().length);
}

// ── 도우미 ──────────────────────────────────────────────
// 씨앗이 같으면 늘 같은 순서의 난수를 만든다.
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// 가중치에 따라 번호 하나를 고른다.
function pick(rand, weights) {
  const total = weights.reduce(function (s, w) { return s + w; }, 0);
  let x = rand() * total;
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i];
    if (x < 0) return i;
  }
  return weights.length - 1;
}

// 보기마다 확률대로 넣을지 정한다. 하나도 안 골랐으면 가장 확률이 높은 것을 넣는다.
function pickEach(rand, probs) {
  const out = [];
  probs.forEach(function (p, i) { if (rand() < p) out.push(i); });
  if (out.length === 0) out.push(probs.indexOf(Math.max.apply(null, probs)));
  return out;
}

// 가중치에 따라 겹치지 않게 count개를 고른다.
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
