// 첫 화면 3D 장면: 제주시 해안, 용두암 → 동문시장 4km 편도 코스, 서풍
// Three.js를 불러오지 못하면 index.html 안의 SVG 그림이 그대로 보여요.
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const box = document.getElementById('hero3d');
if (box) start().catch(err => console.warn('3D 장면을 건너뛰어요:', err));

async function start() {
  const THREE = await import(THREE_URL);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  box.prepend(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const NAVY = 0x17252b;
  scene.background = new THREE.Color(NAVY);
  scene.fog = new THREE.Fog(NAVY, 20, 46);

  const camera = new THREE.PerspectiveCamera(38, 2, 0.1, 100);

  // 빛: 서쪽 낮은 노을빛 + 하늘빛
  scene.add(new THREE.HemisphereLight(0xfff0e4, 0x2a3a40, 1.6));
  const sun = new THREE.DirectionalLight(0xf2a57e, 2.2);
  sun.position.set(-14, 6, -4);
  scene.add(sun);

  // 해안선 모양 (x: 서 → 동, 값이 클수록 바다 쪽으로 나온 곳)
  const coast = x =>
    0.55 * Math.sin(x * 0.55) + 0.3 * Math.sin(x * 1.7 + 1) +
    1.3 * Math.exp(-((x + 8) ** 2) / 1.2);          // 용두암 바위 곶

  // 바다
  const seaGeo = new THREE.PlaneGeometry(70, 40, 140, 80);
  seaGeo.rotateX(-Math.PI / 2);
  seaGeo.translate(0, 0, -12);
  const seaBase = seaGeo.attributes.position.array.slice();
  const sea = new THREE.Mesh(seaGeo, new THREE.MeshStandardMaterial({
    color: 0x3a7488, roughness: 0.5, metalness: 0.1, flatShading: true,
  }));
  scene.add(sea);

  // 땅 (해안선을 따라 자른 판을 살짝 두껍게)
  const shape = new THREE.Shape();
  shape.moveTo(-30, -20);
  for (let x = -30; x <= 30; x += 0.25) shape.lineTo(x, coast(x));
  shape.lineTo(30, -20);
  const landGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false, curveSegments: 1 });
  landGeo.rotateX(-Math.PI / 2);                     // 판의 y → -z, 두께 → 위쪽
  const land = new THREE.Mesh(landGeo, new THREE.MeshStandardMaterial({ color: 0x5d8a5f, roughness: 0.95, flatShading: true }));
  scene.add(land);

  // 도시 건물 (동문시장 쪽에 몰리게)
  const bGeo = new THREE.BoxGeometry(1, 1, 1);
  const bMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.85 });
  const rand = mulberry32(7);
  for (let i = 0; i < 90; i++) {
    const x = -5 + rand() * 17;
    const z = -coast(x) + 1.7 + rand() * 5.5;
    const h = 0.12 + rand() * (x > 3 ? 0.7 : 0.35);
    const b = new THREE.Mesh(bGeo, bMat);
    b.scale.set(0.22 + rand() * 0.3, h, 0.22 + rand() * 0.3);
    b.position.set(x, 0.6 + h / 2, z);
    scene.add(b);
  }

  // 코스: 해안선 바로 안쪽을 따라 용두암(서) → 동문시장(동)
  const X0 = -8, X1 = 7;
  const pts = [];
  for (let i = 0; i <= 30; i++) {
    const x = X0 + (X1 - X0) * (i / 30);
    pts.push(new THREE.Vector3(x, 0.68, -coast(x) + 0.9 + (x > 4 ? (x - 4) * 0.35 : 0)));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const tubeGeo = new THREE.TubeGeometry(curve, 240, 0.09, 8, false);
  const route = new THREE.Mesh(tubeGeo, new THREE.MeshBasicMaterial({ color: 0xf2a57e }));
  scene.add(route);
  const tubeIndexCount = tubeGeo.index.count;

  // 달리는 사람 점과 빛
  const runner = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const glow = new THREE.PointLight(0xffb08a, 6, 5, 1.6);
  runner.add(glow);
  scene.add(runner);

  // 스테이션 기둥
  const pinAt = (p, color) => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 8), new THREE.MeshBasicMaterial({ color: 0xf6f4ef }));
    pole.position.y = 0.7;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14), new THREE.MeshBasicMaterial({ color }));
    head.position.y = 1.5;
    g.add(pole, head);
    g.position.copy(p);
    scene.add(g);
    return head;
  };
  const startHead = pinAt(pts[0], 0xffffff);
  const endHead = pinAt(pts[pts.length - 1], 0xf2a57e);

  // 서풍: 서쪽에서 동쪽으로 흐르는 짧은 바람 줄
  const N = 160;
  const wind = new Float32Array(N * 6);
  const speed = new Float32Array(N);
  const seed = i => {
    const x = -22 + rand() * 44, y = 1.2 + rand() * 3.2, z = -12 + rand() * 18;
    const len = 0.6 + rand() * 1.2;
    wind.set([x, y, z, x + len, y, z], i * 6);
    speed[i] = 2 + rand() * 2.5;
  };
  for (let i = 0; i < N; i++) seed(i);
  const windGeo = new THREE.BufferGeometry();
  windGeo.setAttribute('position', new THREE.BufferAttribute(wind, 3));
  scene.add(new THREE.LineSegments(windGeo, new THREE.LineBasicMaterial({ color: 0xffd2b8, transparent: true, opacity: 0.7 })));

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
    const far = Math.max(1, need / 15.6);
    camera.userData.far = far;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(box);
  resize();

  // 움직임
  const clock = new THREE.Clock();
  let time = 0, paused = reduce.matches, visible = true;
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
    // 바다 물결
    const pos = seaGeo.attributes.position.array;
    for (let i = 0; i < pos.length; i += 3) {
      const x = seaBase[i], z = seaBase[i + 2];
      pos[i + 1] = Math.sin(x * 0.45 + t * 1.1) * 0.12 + Math.cos(z * 0.6 + t * 0.8) * 0.1 - 0.05;
    }
    seaGeo.attributes.position.needsUpdate = true;
    seaGeo.computeVertexNormals();

    // 코스가 그려지고, 점이 따라 달려요
    const k = (t % LOOP) / LOOP;
    const draw = Math.min(1, k / 0.55);
    tubeGeo.setDrawRange(0, Math.floor(tubeIndexCount * draw / 6) * 6);
    const run = Math.min(1, Math.max(0, (k - 0.05) / 0.7));
    runner.position.copy(curve.getPointAt(run)).add(new THREE.Vector3(0, 0.25 + Math.abs(Math.sin(t * 9)) * 0.08, 0));

    // 바람
    const dt = Math.min(0.05, t - (frame.last ?? t));
    frame.last = t;
    for (let i = 0; i < N; i++) {
      const o = i * 6, d = speed[i] * dt;
      wind[o] += d; wind[o + 3] += d;
      if (wind[o] > 24) seed(i), wind[o] -= 46, wind[o + 3] -= 46;
    }
    windGeo.attributes.position.needsUpdate = true;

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
  frame(LOOP * 0.62); // 멈춘 상태여도 코스가 다 그려진 장면을 한 장 보여 줘요
  time = LOOP * 0.62;
  box.classList.add('ready');
  loop();

  // 홈으로 돌아오면 크기를 다시 맞춰요
  window.addEventListener('hashchange', () => requestAnimationFrame(() => { resize(); frame(time); }));
}

function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
