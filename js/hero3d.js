// 첫 화면 3D 장면: 제주시 해안, 용두암 → 동문시장 4km 편도 코스, 서풍, 꼬마 돌하르방
// Three.js를 불러오지 못하면 index.html 안의 SVG 그림이 그대로 보여요.
import { loadThree, buildWorld, makeRoute, makePin, makeHareubang } from './jeju3d.js';

const box = document.getElementById('hero3d');
if (box) start().catch(err => console.warn('3D 장면을 건너뛰어요:', err));

async function start() {
  const THREE = await loadThree();
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  box.prepend(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const { scene, update } = buildWorld(THREE);
  const camera = new THREE.PerspectiveCamera(38, 2, 0.1, 100);

  // 코스: 해안선 바로 안쪽을 따라 용두암(서) → 동문시장(동)
  const route = makeRoute(THREE, scene, -8, 7);
  const { curve, pts, geo: tubeGeo } = route;
  const tubeIndexCount = tubeGeo.index.count;

  // 코스를 따라 걷는 꼬마 돌하르방
  const runner = makeHareubang(THREE);
  scene.add(runner);

  // 스테이션 기둥
  const startHead = makePin(THREE, scene, pts[0], 0xffffff).head;
  const endHead = makePin(THREE, scene, pts[pts.length - 1], 0xf2a57e).head;

  // 화면 위 이름표
  const pinStart = document.getElementById('pinStart');
  const pinEnd = document.getElementById('pinEnd');
  const v = new THREE.Vector3();
  const place = (el, obj) => {
    obj.getWorldPosition(v).project(camera);
    const W = box.clientWidth, half = el.offsetWidth / 2 + 8;
    const x = Math.min(W - half, Math.max(half, (v.x + 1) / 2 * W));   // 이름표가 화면 밖으로 잘리지 않게
    const y = Math.max(el.offsetHeight + 52, (1 - v.y) / 2 * box.clientHeight - 14);  // 위쪽 '움직임 멈추기' 버튼과 겹치지 않게
    el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  };

  // 크기 맞추기
  const resize = () => {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // 코스 양 끝(가로 약 19칸)이 화면 너비에 다 들어오도록 카메라 거리를 정해요
    const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
    const need = 9.8 / Math.tan(hfov / 2);
    camera.userData.far = Math.max(1, need / 15.6);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(box);
  resize();

  // 움직임
  const clock = new THREE.Clock();
  let time = 0, last = 0, paused = reduce.matches, visible = true;
  const motionBtn = document.getElementById('motionBtn');
  const setPaused = p => {
    paused = p;
    motionBtn.textContent = p ? '▶ 움직임 켜기' : '❚❚ 움직임 멈추기';
    motionBtn.setAttribute('aria-pressed', String(p));
  };
  motionBtn.hidden = false;
  setPaused(paused);
  motionBtn.addEventListener('click', () => setPaused(!paused));
  reduce.addEventListener?.('change', e => setPaused(e.matches));
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(box);

  const LOOP = 9; // 초: 코스를 한 번 그리고 달리는 시간
  function frame(t) {
    update(t, t - last);
    last = t;

    // 코스가 그려지고, 돌하르방이 뒤뚱뒤뚱 따라 걸어요
    const k = (t % LOOP) / LOOP;
    const draw = Math.min(1, k / 0.55);
    tubeGeo.setDrawRange(0, Math.floor(tubeIndexCount * draw / 6) * 6);
    // 도착 스테이션 기둥을 가리지 않게 바로 앞에서 멈춰요
    const run = Math.min(1, Math.max(0, (k - 0.05) / 0.7)) * 0.9;
    const walking = run > 0 && run < 0.9;
    const step = walking ? t * 7 : 0;
    runner.position.copy(curve.getPointAt(run)).add(new THREE.Vector3(0, Math.abs(Math.sin(step)) * 0.18 - 0.02, 0));   // 통통 튀며 걸어요
    const dir = curve.getTangentAt(run);
    // 얼굴은 카메라 쪽을 보고, 가는 방향으로 살짝 몸을 틀어요
    runner.rotation.set(0, 0.3 * Math.sign(dir.x), Math.sin(step) * 0.18);

    // 카메라: 남쪽 하늘에서 천천히 흔들리며 내려다보기
    const f = camera.userData.far || 1;
    camera.position.set(Math.sin(t * 0.12) * 2.2 - 0.5, 10 * f, 12 * f);
    camera.lookAt(-0.5, 0, -0.5);

    renderer.render(scene, camera);
    place(pinStart, startHead);
    place(pinEnd, endHead);
  }

  function loop() {
    requestAnimationFrame(loop);
    const dt = clock.getDelta();
    if (paused || !visible || document.hidden || !box.offsetParent) return;
    time += dt;
    frame(time);
  }
  time = last = LOOP * 0.62;
  frame(time); // 멈춘 상태여도 코스가 다 그려진 장면을 한 장 보여 줘요
  box.classList.add('ready');
  loop();

  // 홈으로 돌아오면 크기를 다시 맞춰요
  window.addEventListener('hashchange', () => requestAnimationFrame(() => { resize(); frame(time); }));
}
