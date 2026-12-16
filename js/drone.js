// 코스 화면 '드론으로 미리 보기': 고른 체력 코스를 드론이 꼬마 돌하르방을 따라 낮게 날며 보여 줘요.
// 실제 촬영이 아니라 3D로 만든 가상 드론이에요(용두암·탑동·동문시장은 제주공항 관제권이라 실제 드론 비행에는 승인이 필요해요).
import { loadThree, buildWorld, makeRoute, makePin, makeHareubang, routePoint } from './jeju3d.js';

const box = document.getElementById('droneBox');

// 체력별 코스: 출발은 모두 용두암, 도착만 달라요 (거리는 예시)
const COURSES = {
  beginner: { x1: -1, km: '2.5km', end: '탑동 스테이션', endNote: '탑동 스테이션 도착 · 샤워하고 탑동 광장으로' },
  mid:      { x1: 7,  km: '4km',   end: '동문시장 스테이션', endNote: '동문시장 스테이션 도착 · 샤워하고 시장 저녁' },
  pro:      { x1: 13, km: '8km',   end: '사라봉 스테이션', endNote: '사라봉 스테이션 도착 · 바다 보며 쿨다운' },
};
// 코스 위 안내 (x 위치에 닿으면 화면에 떠요)
const NOTES = [
  [-8,   '용두암 스테이션 · 가방 맡기고 출발'],
  [-5.6, '1.2km 용연 구름다리 · 쉬어 가기 좋아요'],
  [-3,   '탑동 해안 산책로 · 가로등이 이어져 밤에도 밝아요'],
  [0.5,  '화장실 · 편의점 · 급수 지점'],
  [4,    '산지천 따라 시장 쪽으로 · 인도가 넓어요'],
  [7.5,  '동문시장 지나 해안 쪽으로'],
  [10,   '사라봉 오르막 · 길게 코스의 유일한 언덕'],
];

if (box) setup();

function setup() {
  const play = document.getElementById('dronePlay');
  const ui = document.getElementById('droneUi');
  const end = document.getElementById('droneEnd');
  const note = document.getElementById('droneNote');
  const prog = document.getElementById('droneProg');
  const pauseBtn = document.getElementById('dronePause');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const level = () => document.querySelector('#levelSeg button.on')?.dataset.level || 'mid';

  let app = null;         // 3D가 준비되면 채워요
  let state = 'idle';     // idle | flying | paused | done

  play.addEventListener('click', async () => {
    play.disabled = true;
    showMap();
    play.querySelector('b').textContent = '불러오는 중…';
    try {
      app ??= await build();
      begin();
    } catch (err) {
      console.warn('드론 미리 보기를 열지 못했어요:', err);
      play.querySelector('b').textContent = '3D를 불러오지 못했어요';
      return;
    }
    play.querySelector('b').textContent = '드론으로 미리 보기';
    play.disabled = false;
  });
  pauseBtn.addEventListener('click', () => {
    if (state === 'flying') setState('paused');
    else if (state === 'paused') setState('flying');
  });
  document.getElementById('droneReplay').addEventListener('click', begin);
  document.getElementById('droneClose').addEventListener('click', close);
  document.getElementById('droneClose2').addEventListener('click', close);
  // 버튼에 비행 시간 표시: 짧게 약 10초 · 보통 15초 · 길게 19초
  const secs = () => Math.round(6 + ((COURSES[level()] || COURSES.mid).x1 + 8) * 0.6);
  const label = () => { play.querySelector('small').textContent = `${secs()}초`; };
  label();
  // 체력을 바꾸면 그 코스로 다시 날아요
  document.getElementById('levelSeg').addEventListener('click', e => {
    if (!e.target.closest('button')) return;
    setTimeout(() => { label(); if (app && state !== 'idle') { showMap(); begin(); } });   // 화면의 체력 버튼이 먼저 바뀐 뒤에
  });
  // 다른 화면으로 가면 멈춰요
  window.addEventListener('hashchange', () => { if (state !== 'idle' && !box.offsetParent) close(); });

  // 지도 위쪽(안내·멈춤 버튼)이 머리글에 가려 있으면 보이는 곳까지 내려요
  function showMap() {
    const top = box.getBoundingClientRect().top;
    const header = document.querySelector('.site-header')?.offsetHeight || 0;
    if (top < header + 8) box.scrollIntoView({ block: 'start', behavior: reduce.matches ? 'auto' : 'smooth' });
  }

  function setState(s) {
    state = s;
    box.classList.toggle('flying', s !== 'idle');
    ui.hidden = s === 'idle' || s === 'done';
    end.hidden = s !== 'done';
    pauseBtn.textContent = s === 'paused' ? '▶ 계속' : '❚❚ 멈춤';
    pauseBtn.setAttribute('aria-pressed', String(s === 'paused'));
  }

  function close() {
    setState('idle');
    app?.canvas.remove();
    play.focus({ preventScroll: true });
  }

  function begin() {
    app.useCourse(level());
    box.prepend(app.canvas);
    app.resize();
    if (reduce.matches) {          // 움직임 줄이기: 코스 전체 모습 한 장만
      app.show(1);
      document.getElementById('droneEndText').textContent = `${app.course.km} 코스 전체 모습이에요 (움직임 줄이기 설정)`;
      setState('done');
      return;
    }
    app.t = 0;
    setState('flying');
    tick.last = performance.now();
    requestAnimationFrame(tick);
  }

  function tick(now) {
    if (state === 'idle' || state === 'done') return;
    const dt = Math.min(0.05, (now - tick.last) / 1000);
    tick.last = now;
    if (state === 'flying') app.t += dt;
    const k = Math.min(1, app.t / app.duration);
    app.show(k, app.t, dt);
    prog.style.width = (k * 100).toFixed(1) + '%';
    if (app.note !== note.dataset.text) {
      note.dataset.text = app.note;
      note.classList.remove('in');
      void note.offsetWidth;
      note.textContent = app.note;
      note.classList.add('in');
    }
    if (k >= 1) {
      document.getElementById('droneEndText').textContent = `${app.course.km} 코스를 다 봤어요 · 도착 ${app.course.end}`;
      setState('done');
      return;
    }
    requestAnimationFrame(tick);
  }

  async function build() {
    const THREE = await loadThree();
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const canvas = renderer.domElement;
    canvas.className = 'drone-canvas';
    canvas.setAttribute('role', 'img');

    const { scene, update } = buildWorld(THREE, { fogNear: 14, fogFar: 40 });
    const camera = new THREE.PerspectiveCamera(50, 1.5, 0.05, 100);
    const runner = makeHareubang(THREE);
    runner.scale.setScalar(0.9);
    scene.add(runner);

    // 가로등: 코스 바다 쪽을 따라 노란 불빛 (밤길이 밝다는 걸 보여 줘요)
    const lampGeo = new THREE.SphereGeometry(0.045, 8, 6);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, 80);
    scene.add(lamps);

    let route = null, pins = [];
    const app = {
      canvas, t: 0, duration: 15, course: null, note: '',
      useCourse(key) {
        const c = COURSES[key] || COURSES.mid;
        app.course = c;
        route?.remove(); pins.forEach(p => p.remove());
        route = makeRoute(THREE, scene, -8, c.x1);
        pins = [makePin(THREE, scene, route.pts[0], 0xffffff), makePin(THREE, scene, route.pts[route.pts.length - 1], 0xf2a57e)];
        // 길이에 맞춰 비행 시간: 짧게 약 10초 · 보통 15초 · 길게 19초
        app.duration = 6 + (c.x1 + 8) * 0.6;
        // 가로등을 코스 따라 고르게
        const m = new THREE.Matrix4();
        const n = Math.min(80, Math.round((c.x1 + 8) * 2.6));
        lamps.count = n;
        for (let i = 0; i < n; i++) {
          const p = route.curve.getPointAt((i + 0.5) / n);
          m.makeTranslation(p.x, p.y + 0.27, p.z - 0.32);
          lamps.setMatrixAt(i, m);
        }
        lamps.instanceMatrix.needsUpdate = true;
        canvas.setAttribute('aria-label', `드론 미리 보기: 용두암 스테이션에서 ${c.end}까지 ${c.km} 해안 코스를 위에서 따라가요`);
      },
      resize() {
        const w = box.clientWidth, h = box.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      },
      // k: 0 → 1 비행 진행. 이륙(0~0.08) → 돌하르방 따라 낮게(0.08~0.86) → 높이 올라 코스 전체(0.86~1)
      show(k, t = 0, dt = 0) {
        update(t, dt);
        const c = route.curve;
        const smooth = x => x * x * (3 - 2 * x);
        const u = Math.min(1, Math.max(0, (k - 0.08) / 0.78));

        // 돌하르방
        const walking = u > 0 && u < 1;
        const step = walking ? t * 8 : 0;
        runner.position.copy(c.getPointAt(u)).add(new THREE.Vector3(0, Math.abs(Math.sin(step)) * 0.14 - 0.02, 0));
        runner.rotation.set(0, 0.5, Math.sin(step) * 0.16);

        // 따라가는 카메라: 돌하르방 뒤쪽 위, 육지 쪽에서 바다를 끼고
        const follow = uu => {
          const p = c.getPointAt(uu);
          const back = c.getPointAt(Math.max(0, uu - 0.06));
          const dir = new THREE.Vector3().subVectors(p, back).setY(0);
          if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
          dir.normalize();
          const pos = p.clone().addScaledVector(dir, -1.8).add(new THREE.Vector3(0, 2.3, 3.2));   // 뒤쪽 비스듬히, 육지 쪽 위에서
          const look = c.getPointAt(Math.min(1, uu + 0.07)).add(new THREE.Vector3(0, 0.2, -0.6));
          return [pos, look];
        };
        // 코스 전체가 보이는 높은 자리
        const x0 = route.pts[0].x, x1 = route.pts[route.pts.length - 1].x, cx = (x0 + x1) / 2;
        const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
        // 양 끝 기둥(머리까지)이 잘리지 않게 좌우로 넉넉히 여유를 둬요
        const d = Math.max(6, ((x1 - x0) / 2 + 3.5) / Math.tan(hfov / 2) * 1.08);
        // 아래쪽 버튼에 가리지 않게 코스가 화면 위쪽에 오도록 조금 앞쪽을 봐요
        const over = [new THREE.Vector3(cx, d * 0.62, d * 0.7 + 1), new THREE.Vector3(cx, 0.6, 0.4 + d * 0.06)];
        const start = [new THREE.Vector3(x0 - 1, 0.9, 2.2), routePoint(THREE, x0).add(new THREE.Vector3(0, 1, 0))];

        let pos, look;
        if (k < 0.08) {                                      // 이륙: 출발 기둥 앞에서 떠올라요
          const a = smooth(k / 0.08), [fp, fl] = follow(0);
          pos = start[0].clone().lerp(fp, a); look = start[1].clone().lerp(fl, a);
        } else if (k < 0.86) {
          [pos, look] = follow(u);
        } else {                                             // 높이 올라 코스 전체를 보여 줘요
          const a = smooth((k - 0.86) / 0.14), [fp, fl] = follow(1);
          pos = fp.lerp(over[0], a); look = fl.lerp(over[1], a);
        }
        camera.position.copy(pos);
        camera.lookAt(look);
        renderer.render(scene, camera);

        // 지금 지나는 곳 안내
        const x = runner.position.x;
        let text = NOTES[0][1];
        for (const [nx, s] of NOTES) if (x >= nx - 0.2 && nx < app.course.x1 - 0.6) text = s;
        if (u > 0.97) text = app.course.endNote;
        app.note = text;
      },
    };
    new ResizeObserver(() => { if (state !== 'idle') { app.resize(); if (state !== 'flying') app.show(Math.min(1, app.t / app.duration) || 1, app.t); } }).observe(box);
    return app;
  }
}
