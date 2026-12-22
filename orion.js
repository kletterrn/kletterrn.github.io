/* The Orion aircraft in WebGL.
   Home page:  [data-orion-print]   a light copy of the model, printed as a two-ink halftone.
               The pink screen is driven by a light from the left, the green one by a light from the right.
   Case study: [data-orion-viewer]  the full model in plain studio light, loaded on request. */

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const rad = degrees => degrees * Math.PI / 180;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const VERTEX = `#version 300 es
in vec3 position; in vec3 normal; in vec3 color;
uniform mat3 rotation; uniform vec2 scale;
out vec3 vNormal; out vec3 vColor;
void main() {
  vec3 p = rotation * position;
  vNormal = rotation * normal; vColor = color;
  gl_Position = vec4(p.x * scale.x, p.y * scale.y, -p.z * .3, 1.);
}`;

const STUDIO = `#version 300 es
precision highp float;
in vec3 vNormal; in vec3 vColor; out vec4 frag;
void main() {
  vec3 n = normalize(vNormal); if (!gl_FrontFacing) n = -n;
  vec3 light = normalize(vec3(-.4, .6, 1.));
  float key = max(dot(n, light), 0.), fill = max(dot(n, normalize(vec3(.8, .2, -.4))), 0.);
  vec3 c = vColor * (.24 + .86 * key) + vColor * vec3(.16, .3, .25) * fill;
  c += .12 * pow(max(dot(reflect(-light, n), vec3(0., 0., 1.)), 0.), 40.);
  frag = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1.);
}`;

const PRINT = `#version 300 es
precision highp float;
in vec3 vNormal; in vec3 vColor; uniform float cell; out vec4 frag;
const vec3 PAPER = vec3(.961, .969, .965), PINK = vec3(1., .525, .69), GREEN = vec3(.122, .749, .514);
float halftone(float tone, float angle) {
  float c = cos(angle), s = sin(angle);
  vec2 p = mat2(c, s, -s, c) * gl_FragCoord.xy * 3.14159 / cell;
  float dots = .5 + .25 * (cos(p.x * 2.) + cos(p.y * 2.));
  float edge = fwidth(dots) * .8 + .001;
  return smoothstep(dots - edge, dots + edge, tone * 1.04 - .02);
}
void main() {
  vec3 n = normalize(vNormal); if (!gl_FrontFacing) n = -n;
  float dark = 1. - dot(vColor, vec3(.333));
  float left = 1. - clamp(dot(n, normalize(vec3(-.75, .55, .55))) * 1.05, 0., 1.);
  float right = 1. - clamp(dot(n, normalize(vec3(.6, .75, .35))) * 1.05, 0., 1.);
  float pink = halftone(clamp(left * 1.15 - .1 + max(right * 1.5 - .55, 0.) + dark * .7, 0., 1.), .26);
  float green = halftone(clamp(right * 1.5 - .55 + dark * .7, 0., 1.), 1.31);   // only deep shadow, so the body stays clear of the green field
  vec3 c = PAPER * mix(vec3(1.), PINK, pink) * mix(vec3(1.), GREEN, green);
  frag = vec4(c, 1.);
}`;

async function createModel(canvas, url, fragment) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!gl) throw Error('WebGL unavailable');
  const response = await fetch(url);
  if (!response.ok) throw Error('Model unavailable');
  // Format: 'ORN1', vertex count, index count, padding; int16 positions, int8 normals, uint8 colours, uint32 indices
  const data = await response.arrayBuffer(), head = new DataView(data);
  const vertices = head.getUint32(4, true), indices = head.getUint32(8, true);
  if (head.getUint32(0, true) !== 0x314e524f || data.byteLength !== 16 + vertices * 12 + indices * 4) throw Error('Invalid model');

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Renderer unavailable');
  gl.useProgram(program);

  const attribute = (name, values, type) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    const location = gl.getAttribLocation(program, name);
    if (location < 0) return;
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, type, true, 0, 0);
  };
  attribute('position', new Int16Array(data, 16, vertices * 3), gl.SHORT);
  attribute('normal', new Int8Array(data, 16 + vertices * 6, vertices * 3), gl.BYTE);
  attribute('color', new Uint8Array(data, 16 + vertices * 9, vertices * 3), gl.UNSIGNED_BYTE);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(data, 16 + vertices * 12, indices), gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  const uniform = name => gl.getUniformLocation(program, name);
  const rotation = uniform('rotation'), scale = uniform('scale'), cell = uniform('cell');

  return (yaw, pitch, zoom) => {
    const box = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(box.width * dpr)), height = Math.max(1, Math.round(box.height * dpr));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const ratio = width / height, fit = Math.min(.95, ratio * .82) * zoom;
    gl.viewport(0, 0, width, height);
    gl.uniformMatrix3fv(rotation, false, [c, s * sp, -s * cp, -s, c * sp, -c * cp, 0, cp, sp]);
    gl.uniform2f(scale, fit, fit * ratio);
    if (cell) gl.uniform1f(cell, Math.max(4, box.width / 165) * dpr);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, indices, gl.UNSIGNED_INT, 0);
  };
}

/* Drag to rotate. Calls change(dx, dy) in CSS pixels. */
function onDrag(canvas, change) {
  let last = null;
  canvas.addEventListener('pointerdown', event => {
    last = event; canvas.setPointerCapture(event.pointerId); canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', event => {
    if (last?.pointerId !== event.pointerId) return;
    change(event.clientX - last.clientX, event.clientY - last.clientY);
    last = event;
  });
  const end = () => { last = null; canvas.classList.remove('dragging'); };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, end);
}

const print = document.querySelector('[data-orion-print]');
if (print) {
  const start = async () => {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    print.append(canvas);
    const render = await createModel(canvas, '/assets/orion-model-lite.bin', PRINT).catch(error => { canvas.remove(); throw error; });
    let turn = 0, tilt = 0, frame = 0;
    const draw = () => {
      frame = 0;
      const box = print.getBoundingClientRect();
      const passed = reduced.matches ? .5 : clamp((innerHeight - box.top) / (innerHeight + box.height), 0, 1);
      render(rad(74 - passed * 84) + turn, rad(26) + tilt, 1);
    };
    const redraw = () => { frame ||= requestAnimationFrame(draw); };
    onDrag(canvas, (dx, dy) => { turn += dx * .008; tilt = clamp(tilt + dy * .005, -.9, 1.1); redraw(); });
    addEventListener('scroll', redraw, { passive: true });
    new ResizeObserver(redraw).observe(print);
    canvas.addEventListener('webglcontextlost', () => { canvas.remove(); print.classList.remove('is-live'); });
    draw();
    print.classList.add('is-live');
  };
  const near = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    near.disconnect();
    start().catch(() => {});   // the rendered picture stays in place
  }, { rootMargin: '700px 0px' });
  near.observe(print);
}

const viewer = document.querySelector('[data-orion-viewer]');
if (viewer) {
  const find = selector => viewer.querySelector(selector);
  const stage = find('.viewer'), canvas = find('canvas'), load = find('[data-load]'), controls = find('[data-controls]'), status = find('[role="status"]');
  const VIEWS = { overview: [32, 26], side: [90, 0], top: [0, 89] };
  let render, yaw = rad(32), pitch = rad(26), zoom = 1, frame = 0;
  const redraw = () => { if (render) frame ||= requestAnimationFrame(() => { frame = 0; render(yaw, pitch, zoom); }); };
  const turn = (x, y) => { yaw += x; pitch = clamp(pitch + y, -1.3, 1.5); redraw(); };
  const scale = by => { zoom = clamp(zoom + by, .65, 2.8); redraw(); };

  load.addEventListener('click', async () => {
    load.disabled = true;
    status.textContent = 'Loading the aircraft (8 MB).';
    try {
      render = await createModel(canvas, '/assets/orion-model.bin', STUDIO);
      stage.classList.add('is-live');
      load.hidden = true; controls.hidden = false;
      canvas.tabIndex = 0; canvas.focus({ preventScroll: true });
      status.textContent = 'Drag to turn it. With the keyboard, use the arrow keys, plus and minus.';
      redraw();
    } catch {
      load.disabled = false;
      load.textContent = 'Try the 3D view again';
      status.textContent = 'The 3D view could not load. The picture above shows the same model.';
    }
  });
  onDrag(canvas, (dx, dy) => turn(dx * .008, dy * .006));
  controls.addEventListener('click', event => {
    const { view, zoom: by } = event.target.closest('button')?.dataset ?? {};
    if (by) scale(Number(by));
    if (view) { [yaw, pitch] = VIEWS[view].map(rad); zoom = 1; redraw(); }
  });
  canvas.addEventListener('keydown', event => {
    const keys = {
      ArrowLeft: () => turn(-.12, 0), ArrowRight: () => turn(.12, 0), ArrowUp: () => turn(0, .1), ArrowDown: () => turn(0, -.1),
      '+': () => scale(.1), '=': () => scale(.1), '-': () => scale(-.1),
    };
    if (keys[event.key]) { event.preventDefault(); keys[event.key](); }
  });
  new ResizeObserver(redraw).observe(stage);
  canvas.addEventListener('webglcontextlost', () => {
    render = null; stage.classList.remove('is-live'); controls.hidden = true;
    status.textContent = 'The 3D view stopped. Reload the page to open it again.';
  });
}
