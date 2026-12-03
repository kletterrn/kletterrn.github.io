/* The Orion aircraft in real 3D inside its homepage panel.
   Scroll flies it in and turns it; the pointer tilts it; dragging spins it. A plain click still opens the case study.
   Desktop with a fine pointer only: phones keep the static render. */
import {WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry, BufferAttribute, Mesh, MeshStandardMaterial, DirectionalLight, HemisphereLight, Group, DoubleSide, ACESFilmicToneMapping, SRGBColorSpace} from 'three';

const panel = document.querySelector('.portfolio-home .project-orion');
const display = panel?.querySelector('.orion-display');
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const compact = matchMedia('(max-width: 900px)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = t => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

function parseModel(buffer) {
  const head = new DataView(buffer);
  if (head.getUint32(0, true) !== 0x314e524f) throw Error('Invalid model');
  const count = head.getUint32(4, true), indices = head.getUint32(8, true);
  if (buffer.byteLength !== 16 + count * 12 + indices * 4) throw Error('Incomplete model');
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Int16Array(buffer, 16, count * 3), 3, true));
  geometry.setAttribute('normal', new BufferAttribute(new Int8Array(buffer, 16 + count * 6, count * 3), 3, true));
  geometry.setAttribute('color', new BufferAttribute(new Uint8Array(buffer, 16 + count * 9, count * 3), 3, true));
  geometry.setIndex(new BufferAttribute(new Uint32Array(buffer, 16 + count * 12, indices), 1));
  return geometry;
}

async function start() {
  const response = await fetch('/assets/orion-model-lite.bin');
  if (!response.ok) throw Error('Model unavailable');
  const geometry = parseModel(await response.arrayBuffer());

  const canvas = document.createElement('canvas');
  canvas.className = 'orion-3d';
  canvas.setAttribute('aria-hidden', 'true');
  panel.append(canvas);

  const renderer = new WebGLRenderer({canvas, alpha: true, antialias: true, powerPreference: 'high-performance'});
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;
  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, .1, 40);
  camera.position.set(0, 1.25, 3.4);
  camera.lookAt(0, 0, 0);

  // model space is z-up with the wings along x; turn it into three's y-up world
  const mesh = new Mesh(geometry, new MeshStandardMaterial({vertexColors: true, roughness: .42, metalness: .18, side: DoubleSide}));
  mesh.rotation.x = -Math.PI / 2;
  const craft = new Group();
  craft.add(mesh);
  scene.add(craft);

  scene.add(new HemisphereLight(0xa9bde0, 0x0b1324, .7));
  const key = new DirectionalLight(0xffffff, 2.6); key.position.set(-2.5, 3.5, 3); scene.add(key);
  const cobalt = new DirectionalLight(0x3d8bf2, 3.2); cobalt.position.set(3, 1, -3); scene.add(cobalt);
  const violet = new DirectionalLight(0x7a4cd0, 2.4); violet.position.set(-3, -1.5, -2.5); scene.add(violet);

  const caption = panel.querySelector('.panel-caption');
  if (caption) caption.textContent = document.documentElement.lang === 'de' ? 'Ziehen, um das Flugzeug zu drehen.' : 'Drag to turn the aircraft.';

  let visible = true, frame = 0, last = 0;
  const tilt = {x: 0, y: 0, tx: 0, ty: 0};
  const spin = {yaw: 0, pitch: 0, ty: 0, tp: 0, vel: 0};
  let down = null, dragged = false;

  function size() {
    const r = panel.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    // keep the aircraft on the right of the panel, clear of the title
    camera.setViewOffset(r.width, r.height, -r.width * .16, -r.height * .06, r.width, r.height);
    camera.updateProjectionMatrix();
  }

  function pose(now) {
    const r = panel.getBoundingClientRect();
    const p = reduced.matches ? .55 : clamp((innerHeight - r.top) / (innerHeight + r.height));
    const enter = smooth(clamp(p / .45)), cruise = clamp((p - .45) / .55);
    const t = reduced.matches ? 0 : now / 1000;
    craft.position.set(mix(2.8, 0, enter), mix(-.5, 0, enter) + Math.sin(t * .9) * .025, mix(-1.8, 0, enter));
    craft.rotation.set(
      mix(.18, 0, enter) + cruise * .12 + tilt.y + spin.pitch,
      // nose is model +y: ~2.1 rad points it along the fly-in path, ~2.55 is a three-quarter front view
      mix(2.1, 2.55, enter) - cruise * .7 + tilt.x + spin.yaw,
      mix(.55, .08, enter) + Math.sin(t * .7) * .03,
      'YXZ');
  }

  function draw(now) {
    frame = 0;
    const dt = Math.min(.05, (now - (last || now)) / 1000); last = now;
    tilt.x += (tilt.tx - tilt.x) * .08; tilt.y += (tilt.ty - tilt.y) * .08;
    if (!down) { spin.ty += spin.vel * dt; spin.vel *= .92; }
    spin.yaw += (spin.ty - spin.yaw) * .18; spin.pitch += (spin.tp - spin.pitch) * .18;
    size(); pose(now);
    renderer.render(scene, camera);
    if (visible && !document.hidden) frame = requestAnimationFrame(draw);
  }
  const wake = () => { if (!frame && visible && !document.hidden) { last = 0; frame = requestAnimationFrame(draw); } };

  panel.addEventListener('pointermove', event => {
    const r = panel.getBoundingClientRect();
    tilt.tx = ((event.clientX - r.left) / r.width - .5) * .35;
    tilt.ty = ((event.clientY - r.top) / r.height - .5) * .2;
  }, {passive: true});
  panel.addEventListener('pointerleave', () => { tilt.tx = tilt.ty = 0; });
  panel.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    down = {x: event.clientX, y: event.clientY, yaw: spin.ty, pitch: spin.tp, t: performance.now(), lx: event.clientX};
    dragged = false; spin.vel = 0;
  });
  addEventListener('pointermove', event => {
    if (!down) return;
    const dx = event.clientX - down.x, dy = event.clientY - down.y;
    if (!dragged && Math.hypot(dx, dy) > 6) { dragged = true; panel.classList.add('is-dragging'); }
    if (!dragged) return;
    const now = performance.now();
    spin.vel = (event.clientX - down.lx) * .012 / Math.max(.008, (now - down.t) / 1000);
    down.lx = event.clientX; down.t = now;
    spin.ty = down.yaw + dx * .012;
    spin.tp = clamp(down.pitch + dy * .006, -.55, .55);
  }, {passive: true});
  addEventListener('pointerup', () => { down = null; panel.classList.remove('is-dragging'); });
  // a drag must not count as a click on the panel link
  panel.addEventListener('click', event => { if (dragged) { event.preventDefault(); dragged = false; } }, true);
  panel.addEventListener('dragstart', event => event.preventDefault());

  addEventListener('scroll', wake, {passive: true});
  addEventListener('resize', wake, {passive: true});
  document.addEventListener('visibilitychange', wake);
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); cancelAnimationFrame(frame); frame = 0; canvas.remove(); panel.classList.remove('has-orion-3d'); });
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(panel);

  size(); pose(performance.now()); renderer.render(scene, camera);
  panel.classList.add('has-orion-3d');
  wake();
}

if (panel && display && fine.matches && !compact.matches) {
  // fetch the model only when the panel is close to the viewport
  const lazy = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    lazy.disconnect();
    start().catch(() => {});
  }, {rootMargin: '900px 0px'});
  lazy.observe(panel);
}
