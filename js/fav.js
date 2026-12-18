// 찜 버튼 모양. 여러 화면이 같이 쓰고, 눌렀을 때 저장하는 일은 js/account.js가 해요.
// kind: course, station, place, oreum, activity / id: data/ 파일의 항목 번호
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const favs = new Set(); // 'course|yongduam-dongmun' 모양으로 담아요. 로그인하면 서버에서 채워요

export const favBtn = (kind, id, name) => {
  const on = favs.has(`${kind}|${id}`);
  return `<button type="button" class="fav" data-fav="${esc(`${kind}|${id}`)}" aria-pressed="${on}" aria-label="${esc(name)} 찜하기">${on ? '♥ 찜했어요' : '♡ 찜하기'}</button>`;
};

// 화면에 이미 그려진 찜 버튼을 지금 상태에 맞춰요
export function paintFavs(root = document) {
  root.querySelectorAll('[data-fav]').forEach(b => {
    const on = favs.has(b.dataset.fav);
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? '♥ 찜했어요' : '♡ 찜하기';
  });
}
