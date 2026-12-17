// 활동·오름 그림을 같은 모양으로 그려요.
// 그림(image)이 있으면 Gemini로 만든 그림이라 오른쪽 아래에 "AI로 만든 이미지"를 작게 표시하고,
// 없거나 파일을 못 불러오면 프로젝트 색으로 그린 기본 그림(default.svg)을 표시 없이 보여 줘요.
export const DEFAULT_IMAGE = 'images/activities/default.svg';
export const AI_LABEL = 'AI로 만든 이미지';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// item: { image, name }, big: 큰 그림이면 true, 목록 썸네일이면 false
export function picture(item, big, { defaultImage = DEFAULT_IMAGE, label = AI_LABEL } = {}) {
  const ai = !!item.image, size = big ? 501 : 72;
  const img = `<img src="${esc(item.image || defaultImage)}" alt="${big ? esc(item.name) + ' 그림' : ''}" width="${size}" height="${size}"${big ? '' : ' loading="lazy"'} onerror="this.onerror=null;this.src='${esc(defaultImage)}';this.parentNode.classList.remove('ai')">`;
  return `<figure class="ac-fig ${big ? 'big' : 'thumb'}${ai ? ' ai' : ''}">${img}<figcaption>${esc(label)}</figcaption></figure>`;
}
