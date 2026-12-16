// 첫 화면 3D 장면과 코스 드론 미리 보기가 함께 쓰는 제주시 해안 3D 재료
// (바다, 땅, 건물, 서풍, 코스 줄, 스테이션 기둥, 꼬마 돌하르방)
export const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
export const NAVY = 0x17252b;

let threePromise;
export function loadThree() {
  threePromise ??= import(THREE_URL);
  return threePromise;
}

// 해안선 모양 (x: 서 → 동, 값이 클수록 바다 쪽으로 나온 곳)
export const coast = x =>
  0.55 * Math.sin(x * 0.55) + 0.3 * Math.sin(x * 1.7 + 1) +
  1.3 * Math.exp(-((x + 8) ** 2) / 1.2);          // 용두암 바위 곶

// 코스가 지나는 줄(z): 해안선 바로 안쪽, 동문시장 지나서는 조금 더 안쪽으로
export const routeZ = x => -coast(x) + 0.9 + Math.min(Math.max(x - 4, 0), 3) * 0.35;

// 사라봉: 길게 코스 끝쪽의 낮은 언덕 (높이 1.3)
const HILL = { x: 11, z: 3.0, h: 1.3, s2: 2.2 };
export const hillH = (x, z) => HILL.h * Math.exp(-((x - HILL.x) ** 2 + (z - HILL.z) ** 2) / HILL.s2);

// 코스 위 한 점 (사라봉에서는 언덕을 따라 올라가요)
export const routePoint = (THREE, x) => {
  const z = routeZ(x);
  return new THREE.Vector3(x, 0.68 + hillH(x, z), z);
};

export function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// 바다·땅·건물·빛·바람을 넣은 장면. update(t, dt)로 물결과 바람을 움직여요.
export function buildWorld(THREE, { fogNear = 20, fogFar = 46 } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(NAVY);
  scene.fog = new THREE.Fog(NAVY, fogNear, fogFar);
  const rand = mulberry32(7);

  // 빛: 서쪽 낮은 노을빛 + 하늘빛
  scene.add(new THREE.HemisphereLight(0xfff0e4, 0x2a3a40, 1.6));
  const sun = new THREE.DirectionalLight(0xf2a57e, 2.2);
  sun.position.set(-14, 6, -4);
  scene.add(sun);

  // 바다
  const seaGeo = new THREE.PlaneGeometry(70, 40, 140, 80);
  seaGeo.rotateX(-Math.PI / 2);
  seaGeo.translate(0, 0, -12);
  const seaBase = seaGeo.attributes.position.array.slice();
  scene.add(new THREE.Mesh(seaGeo, new THREE.MeshStandardMaterial({
    color: 0x3a7488, roughness: 0.5, metalness: 0.1, flatShading: true,
  })));

  // 땅 (해안선을 따라 자른 판을 살짝 두껍게)
  const shape = new THREE.Shape();
  shape.moveTo(-30, -20);
  for (let x = -30; x <= 30; x += 0.25) shape.lineTo(x, coast(x));
  shape.lineTo(30, -20);
  const landGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false, curveSegments: 1 });
  landGeo.rotateX(-Math.PI / 2);                     // 판의 y → -z, 두께 → 위쪽
  scene.add(new THREE.Mesh(landGeo, new THREE.MeshStandardMaterial({ color: 0x5d8a5f, roughness: 0.95, flatShading: true })));

  // 사라봉 언덕: 땅 위에 볼록하게 올린 판
  const hillGeo = new THREE.PlaneGeometry(7, 5.8, 42, 36);
  hillGeo.rotateX(-Math.PI / 2);
  hillGeo.translate(HILL.x, 0, HILL.z + 0.1);
  const hp = hillGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) hp.setY(i, 0.6 + hillH(hp.getX(i), hp.getZ(i)) - 0.004);
  hillGeo.computeVertexNormals();
  scene.add(new THREE.Mesh(hillGeo, new THREE.MeshStandardMaterial({ color: 0x5d8a5f, roughness: 0.95, flatShading: true })));

  // 도시 건물 (동문시장 쪽에 몰리게) · 코스 줄과 언덕 위에는 짓지 않아요
  const bGeo = new THREE.BoxGeometry(1, 1, 1);
  const bMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.85 });
  for (let i = 0; i < 90; i++) {
    const x = -5 + rand() * 17;
    const z = -coast(x) + 1.7 + rand() * 5.5;
    if (Math.abs(z - routeZ(x)) < 0.75 || hillH(x, z) > 0.12) { rand(); rand(); rand(); continue; }
    const h = 0.12 + rand() * (x > 3 ? 0.7 : 0.35);
    const b = new THREE.Mesh(bGeo, bMat);
    b.scale.set(0.22 + rand() * 0.3, h, 0.22 + rand() * 0.3);
    b.position.set(x, 0.6 + h / 2, z);
    scene.add(b);
  }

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

  function update(t, dt) {
    const pos = seaGeo.attributes.position.array;
    for (let i = 0; i < pos.length; i += 3) {
      const x = seaBase[i], z = seaBase[i + 2];
      pos[i + 1] = Math.sin(x * 0.45 + t * 1.1) * 0.12 + Math.cos(z * 0.6 + t * 0.8) * 0.1 - 0.05;
    }
    seaGeo.attributes.position.needsUpdate = true;
    seaGeo.computeVertexNormals();

    for (let i = 0; i < N; i++) {
      const o = i * 6, d = speed[i] * Math.min(dt, 0.05);
      wind[o] += d; wind[o + 3] += d;
      if (wind[o] > 24) seed(i), wind[o] -= 46, wind[o + 3] -= 46;
    }
    windGeo.attributes.position.needsUpdate = true;
  }

  return { scene, update };
}

// 코스 줄: x0(서) → x1(동). remove()로 지워요.
export function makeRoute(THREE, scene, x0, x1) {
  const pts = [];
  for (let i = 0; i <= 30; i++) pts.push(routePoint(THREE, x0 + (x1 - x0) * (i / 30)));
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 240, 0.09, 8, false);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xf2a57e }));
  scene.add(mesh);
  return {
    curve, pts, geo, mesh,
    remove() { scene.remove(mesh); geo.dispose(); mesh.material.dispose(); },
  };
}

// 스테이션 기둥: 흰 기둥 + 둥근 머리
export function makePin(THREE, scene, p, color) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 8), new THREE.MeshBasicMaterial({ color: 0xf6f4ef }));
  pole.position.y = 0.7;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14), new THREE.MeshBasicMaterial({ color }));
  head.position.y = 1.5;
  g.add(pole, head);
  g.position.copy(p);
  scene.add(g);
  return { group: g, head, remove() { scene.remove(g); } };
}

// 꼬마 돌하르방: 큰 머리에 짧은 몸(2등신), 둥근 벙거지 모자, 반짝이는 왕눈, 발그레한 볼, 배 위의 작은 두 손
export function makeHareubang(THREE) {
  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
  const stone = mat(0x5d646a);
  const dark = mat(0x343a3f);
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cheek = new THREE.MeshBasicMaterial({ color: 0xf4a3a0, transparent: true, opacity: 0.85 });
  const g = new THREE.Group();
  const part = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z); o.scale.set(sx, sy, sz);
    g.add(o);
    return o;
  };
  const ball = (r, w = 20, h = 16) => new THREE.SphereGeometry(r, w, h);

  // 몸: 통통한 달걀 모양, 짧은 발 두 개
  part(ball(0.2), stone, 0, 0.2, 0, 1, 0.95, 0.9);
  for (const s of [-1, 1]) part(ball(0.07, 12, 10), dark, s * 0.09, 0.03, 0.05, 1, 0.6, 1.3);
  // 배 위에 포갠 작은 두 손
  part(new THREE.CapsuleGeometry(0.04, 0.12, 6, 10), stone, -0.01, 0.27, 0.18, 1, 1, 0.8).rotation.z = Math.PI / 2;
  part(new THREE.CapsuleGeometry(0.04, 0.12, 6, 10), stone, 0.02, 0.17, 0.19, 1, 1, 0.8).rotation.z = Math.PI / 2;

  // 큰 머리
  part(ball(0.27, 24, 18), stone, 0, 0.6, 0, 1, 0.95, 0.92);
  // 벙거지 모자: 둥근 꼭대기 + 도톰한 테
  part(ball(0.21, 20, 12), stone, 0, 0.8, -0.01, 1, 0.9, 1);
  part(new THREE.TorusGeometry(0.22, 0.04, 10, 24), dark, 0, 0.77, -0.01).rotation.x = Math.PI / 2;

  // 반짝이는 왕눈 두 개
  for (const s of [-1, 1]) {
    part(ball(0.07, 16, 12), dark, s * 0.1, 0.62, 0.21, 1, 1.1, 0.6);
    part(ball(0.022, 10, 8), white, s * 0.1 - 0.02, 0.65, 0.255);   // 눈 반짝
    part(ball(0.05, 12, 8), cheek, s * 0.17, 0.52, 0.2, 1, 0.6, 0.3); // 발그레한 볼
  }
  // 동그란 코와 웃는 입
  part(ball(0.05, 14, 10), stone, 0, 0.54, 0.25, 1, 0.9, 0.9);
  const smile = part(new THREE.TorusGeometry(0.05, 0.012, 6, 16, Math.PI), dark, 0, 0.47, 0.235);
  smile.rotation.z = Math.PI;

  // 얼굴을 비추는 은은한 빛
  const glow = new THREE.PointLight(0xdfe9ff, 3, 3, 1.6);
  glow.position.set(0, 0.8, 0.8);
  g.add(glow);

  g.scale.setScalar(1.25);
  return g;
}
