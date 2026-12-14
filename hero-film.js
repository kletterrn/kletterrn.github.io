/* Hero film: the glass bolt from the hero photograph, path-traced in Blender (tools/hero_film.py).
   At the top of the page an idle shot glides slowly back and forth on its own, 30 frames a second;
   scrolling hands over to the scroll film, which follows progress through the hero and ends lit. Frames carry the glass silhouette as
   alpha, so the glass covers the cursor effect behind it. The canvas sits above the hero's side
   shade, so that shade is painted onto the glass here.
   The page itself already shows the film's first frame (the picture in index.html), so the canvas
   takes over in place with nothing to swap. Reduced motion keeps the photograph; Save-Data keeps
   the first frame as a still. While the page's loader is up (index.html), downloading starts at once and
   progress is reported to it: herofilm:progress (0..1) and herofilm:ready, once the loop and the scroll
   film's key frames are here (or have failed). */
(() => {
 const hero = document.querySelector('.portfolio-home .code-hero');
 const art = hero?.querySelector('.hero-crystal');
 const stage = hero?.querySelector('.hero-scene');
 if (!hero || !art || !stage || !window.createImageBitmap) return;
 if (matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) return;

 const VERSION = '76bc97f615', LOOP_SECONDS = 16;  // the loop's glide there and back: 478 frames, 30 a second
 const pinned = matchMedia('(min-width: 1101px)');
 const narrow = matchMedia('(max-width: 760px)');
 const size = narrow.matches ? 960 : 1920;
 const clamp = v => Math.min(1, Math.max(0, v));
 const smooth = t => t * t * (3 - 2 * t);

 // One image sequence. step: phones take every other scroll frame (half the download), the loop
 // always plays every frame. bounce: the loop is one slow glide, played forwards and then backwards.
 // behind/ahead: the frames decoded around the playhead, nearest first; keep leaves room for them
 // plus two in flight, so a frame about to be shown is never dropped.
 function track(name, count, step, behind, ahead, bounce) {
  return {name, step, behind, ahead, bounce, last: Math.floor((count - 1) / step) * step, keep: behind + ahead + 3,
   head: 0, want: [], blobs: [], bitmaps: new Map(), decoding: new Set(), loaded: 0};
 }
 const scroll = track('scroll', 288, size > 1000 ? 1 : 2, 3, 3, false);
 const loop = track('loop', 240, 1, 1, 4, true);
 const src = (t, i) => `/assets/hero-film/${t.name}-${size}/${String(i + 1).padStart(3, '0')}.webp?v=${VERSION}`;
 // positions in one round of a bouncing track (there and back), and the frame at the n-th position
 const round = t => 2 * t.last / t.step;
 const frameAt = (t, n) => {
  if (!t.bounce) return Math.min(t.last, Math.max(0, n * t.step));
  const m = ((n % round(t)) + round(t)) % round(t);
  return (m <= t.last / t.step ? m : round(t) - m) * t.step;
 };
 const gap = (a, b) => Math.abs(a - b);

 const canvas = document.createElement('canvas');
 canvas.className = 'hero-film';
 canvas.setAttribute('aria-hidden', 'true');
 const ctx = canvas.getContext('2d');
 const shade = document.createElement('canvas'), sctx = shade.getContext('2d');
 if (!ctx || !sctx) return;

 let shown = 0, frame = 0, visible = true, live = false, painted = '', loopStart = 0, shadeKey = '';

 // load order: the whole loop (it plays first), then the scroll film every 24th frame first and the
 // gaps after, so any scroll position has a frame nearby. Frame 0 is the picture already on the page.
 const queue = [];
 for (let i = 0; i <= loop.last; i += loop.step) queue.push([loop, i]);
 const loopTotal = queue.length;
 const seen = new Set([0]);
 const pass = k => { for (let i = 0; i <= scroll.last; i += k * scroll.step) if (!seen.has(i)) { seen.add(i); queue.push([scroll, i]); } };
 pass(24);
 if (!seen.has(scroll.last)) { seen.add(scroll.last); queue.push([scroll, scroll.last]); }
 // what the loader waits for: the whole loop and the scroll film's key frames
 const essential = queue.length;
 for (const k of [12, 6, 3, 1]) pass(k);
 let active = 0, settled = 0;
 const report = () => {
  document.dispatchEvent(new CustomEvent('herofilm:progress', {detail: Math.min(1, settled / essential)}));
  if (settled === essential) document.dispatchEvent(new Event('herofilm:ready'));
 };
 function pump() {
  while (active < 6 && queue.length) {
   const [t, i] = queue.shift();
   active++;
   fetch(src(t, i)).then(r => r.ok ? r.blob() : Promise.reject(r.status))
    .then(blob => {
     t.blobs[i] = blob;
     // the loop starts once all of it is here, at its first frame, which is the still on screen
     if (t === loop && ++loop.loaded === loopTotal) loopStart = performance.now();
     wake();
    })
    .catch(() => {})
    .finally(() => { active--; if (settled < essential) { settled++; report(); } pump(); });
  }
 }

 const release = (t, k) => { t.bitmaps.get(k).close(); t.bitmaps.delete(k); };
 function decode(t, i) {
  if (t.bitmaps.has(i) || t.decoding.has(i) || !t.blobs[i]) return;
  t.decoding.add(i);
  const opts = canvas.width && canvas.width < size ? {resizeWidth: canvas.width, resizeHeight: canvas.height, resizeQuality: 'high'} : {};
  createImageBitmap(t.blobs[i], opts).then(bitmap => {
   t.decoding.delete(i);
   t.bitmaps.set(i, bitmap);
   // over budget: drop frames the playhead no longer wants, farthest first; scroll frame 0 always stays
   if (t.bitmaps.size > t.keep) {
    const spare = [...t.bitmaps.keys()].filter(k => !t.want.includes(k) && (t.bounce || k)).sort((a, b) => gap(b, t.head) - gap(a, t.head));
    for (const k of spare.slice(0, t.bitmaps.size - t.keep)) release(t, k);
   }
   wake();
  }, () => t.decoding.delete(i));
 }

 function nearest(t, x) {
  let best = -1, d = Infinity;
  for (const k of t.bitmaps.keys()) { const e = gap(k, x); if (e < d) { d = e; best = k; } }
  return best;
 }

 // the frames to blend at position v along a track (in steps), with their weights, and the frames to
 // decode next in the direction of play; falls back to the nearest decoded frame
 function layers(t, v, weight, out) {
  const n = Math.floor(v), f = v - n, a = frameAt(t, n), b = frameAt(t, n + 1);
  t.head = a;
  t.want = [];
  for (let k = 0; k <= t.ahead + t.behind; k++) {
   const i = frameAt(t, n + (k <= t.ahead ? k : t.ahead - k));
   if (!t.want.includes(i)) t.want.push(i);
  }
  for (const i of t.want) decode(t, i);
  const A = t.bitmaps.get(a), B = t.bitmaps.get(b);
  if (A && B) { out.push([A, weight * (1 - f), `${t.name}${a}`], [B, weight * f, `${t.name}${b}`]); return; }
  const near = A ? a : nearest(t, a);
  if (near >= 0) out.push([t.bitmaps.get(near), weight, `${t.name}${near}`]);
 }

 function progress() {
  const top = document.querySelector('.header')?.getBoundingClientRect().bottom || 0;
  const r = hero.getBoundingClientRect();
  // pinned: the stage holds while the hero scrolls past; otherwise the film plays as the hero leaves
  return clamp((top - r.top) / Math.max(1, pinned.matches ? r.height - stage.offsetHeight : r.height * .55));
 }

 function resize() {
  const width = Math.min(size, Math.round(art.offsetWidth * Math.min(devicePixelRatio || 1, 2)));
  if (width && width !== canvas.width) {
   canvas.width = shade.width = width;
   canvas.height = shade.height = Math.round(width / 1.5);
   painted = shadeKey = '';
  }
 }

 // hero.css shades the scene's top, left and bottom for the headline (.hero-scene::after). The same
 // gradients, mapped into the canvas's own pixels, so the glass is shaded exactly as the picture was.
 // top: [px from the top, alpha]; left and bottom: [fraction of the scene, alpha]
 const SHADES = {
  wide: {top: [[0, 1], [30, .949], [100, .651], [190, .239], [280, 0]], left: [[0, .949], [.31, .659], [.72, .149], [1, .02]], bottom: [[0, 1], [.17, .878], [.45, .149], [.65, 0]]},
  narrow: {top: [[0, 1], [65, .749], [180, 0]], left: [[0, .851], [1, .302]], bottom: [[0, 1], [.25, .878], [.68, .149], [1, 0]]},
 };
 function buildShade() {
  const s = stage.getBoundingClientRect(), a = art.getBoundingClientRect();
  const key = [s.width, s.height, a.left - s.left, a.top - s.top, a.width, canvas.width, narrow.matches].map(v => Math.round(+v)).join();
  if (key === shadeKey) return;
  shadeKey = key;
  const k = canvas.width / a.width, ox = (s.left - a.left) * k, oy = (s.top - a.top) * k, W = s.width * k, H = s.height * k;
  const set = SHADES[narrow.matches ? 'narrow' : 'wide'], depth = set.top[set.top.length - 1][0];
  const fill = (g, stops, scale) => {
   for (const [at, alpha] of stops) g.addColorStop(at / scale, `rgba(18,14,27,${alpha})`);
   sctx.fillStyle = g;
   sctx.fillRect(0, 0, shade.width, shade.height);
  };
  sctx.clearRect(0, 0, shade.width, shade.height);
  fill(sctx.createLinearGradient(0, oy, 0, oy + depth * k), set.top, depth);
  fill(sctx.createLinearGradient(ox, 0, ox + W, 0), set.left, 1);
  fill(sctx.createLinearGradient(0, oy + H, 0, oy), set.bottom, 1);
 }

 function draw(now) {
  frame = 0;
  const p = progress(), target = p * scroll.last;
  hero.style.setProperty('--film', p.toFixed(4));
  hero.style.setProperty('--film-centre', smooth(clamp((p - .05) / .35)).toFixed(4));
  hero.classList.toggle('is-film-deep', p > .2);
  // ease towards the scroll position: wheel steps become a continuous camera move
  shown += (target - shown) * .16;
  if (Math.abs(target - shown) < .01) shown = target;
  // the idle shot gives way to the scroll film over the first stretch of scroll
  const handover = loopStart ? smooth(clamp(shown / (scroll.last * .06))) : 1;
  const out = [];
  if (handover < 1) layers(loop, ((now - loopStart) / 1000 / LOOP_SECONDS % 1) * round(loop), 1 - handover, out);
  else for (const k of [...loop.bitmaps.keys()]) release(loop, k);  // scrolled past the loop: free its memory
  if (handover > 0) layers(scroll, shown / scroll.step, handover, out);
  const shadeAlpha = pinned.matches ? clamp(1 - p * 3) : 1;
  const key = out.map(([, w, id]) => `${id}:${w.toFixed(3)}`).join() + `|${shadeAlpha.toFixed(3)}`;
  if (key !== painted && out.length) {
   ctx.globalCompositeOperation = 'source-over';
   ctx.globalAlpha = 1;
   ctx.clearRect(0, 0, canvas.width, canvas.height);
   // weighted frames add up to an exact crossfade, transparency included
   ctx.globalCompositeOperation = 'lighter';
   for (const [bitmap, w] of out) if (w > .001) { ctx.globalAlpha = Math.min(1, w); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); }
   if (shadeAlpha > .001) {
    buildShade();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = shadeAlpha;
    ctx.drawImage(shade, 0, 0);
   }
   ctx.globalCompositeOperation = 'source-over';
   ctx.globalAlpha = 1;
   painted = key;
  }
  if (shown !== target || handover < 1) wake();
 }
 function wake() { if (live && !frame && visible && !document.hidden) frame = requestAnimationFrame(draw); }

 function begin() {
  live = true;
  resize();
  art.prepend(canvas);
  // paint the first frame now and hand over in the same frame: the canvas covers the picture exactly
  draw(performance.now());
  hero.classList.add('has-hero-film');
  // the rest loads once the page itself has finished, or at once while the loader waits for it
  const rest = () => pump();
  if (document.documentElement.classList.contains('is-loading')) rest();
  else if (document.readyState === 'complete') setTimeout(rest, 200); else addEventListener('load', () => setTimeout(rest, 200), {once: true});
 }

 addEventListener('scroll', wake, {passive: true});
 addEventListener('resize', () => { resize(); wake(); }, {passive: true});
 document.addEventListener('visibilitychange', wake);
 new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(hero);

 // frame 0 comes from the picture already on screen; only if it shows something else is it fetched
 const still = art.querySelector('img');
 const first = () => fetch(src(scroll, 0)).then(r => r.ok ? r.blob() : Promise.reject(r.status)).then(blob => createImageBitmap(scroll.blobs[0] = blob));
 (still ? still.decode() : Promise.reject())
  .then(() => still.currentSrc.includes(`/assets/hero-film/scroll-${size}/001.webp`) ? createImageBitmap(still) : first(), first)
  .then(bitmap => { scroll.bitmaps.set(0, bitmap); begin(); })
  .catch(() => document.dispatchEvent(new Event('herofilm:ready')));
})();
