/* Scroll scenes for the homepage: a spectral light sweep across each band heading,
   the Ignis screen rising from flat to upright, and the pinned How I work story.
   Off for reduced motion; the story pins only on wide screens. */
const home = document.querySelector('.portfolio-home');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wide = matchMedia('(min-width: 1001px)');
const clamp = v => Math.min(1, Math.max(0, v));

if (home) {
  const headings = [...home.querySelectorAll('.band-head h2, .contact-band h2')];
  const ignis = home.querySelector('.project-ignis');
  const about = home.querySelector('#about');
  const story = about?.querySelector('.how-story');
  const scenes = story ? [...story.querySelectorAll('.how-scene')] : [];
  const meter = story ? [...story.querySelectorAll('.how-meter i')] : [];
  let frame = 0;

  function update() {
    frame = 0;
    const still = reduced.matches;
    home.classList.toggle('has-scroll-scenes', !still);
    const pinned = !still && wide.matches && scenes.length > 0;
    about?.classList.toggle('has-how-story', pinned);
    if (still) return;
    const h = innerHeight;
    for (const heading of headings) {
      const top = heading.getBoundingClientRect().top;
      // starts dim near the bottom of the screen, fully lit by the upper middle
      heading.style.setProperty('--sweep', clamp((h * .95 - top) / (h * .5)).toFixed(3));
    }
    if (ignis) {
      const top = ignis.getBoundingClientRect().top;
      ignis.style.setProperty('--rise', (1 - clamp((h - top) / (h * .75))).toFixed(3));
    }
    if (pinned) {
      const header = document.querySelector('.header')?.getBoundingClientRect().bottom || 0;
      const r = story.getBoundingClientRect(), stage = story.firstElementChild.offsetHeight;
      const x = clamp((header - r.top) / Math.max(1, r.height - stage)) * scenes.length;
      const active = Math.min(scenes.length - 1, Math.floor(x));
      scenes.forEach((scene, i) => {
        scene.classList.toggle('is-active', i === active);
        scene.style.setProperty('--scene-p', clamp(x - i).toFixed(3));
      });
      meter.forEach((bar, i) => bar.style.setProperty('--fill', clamp(x - i).toFixed(3)));
    } else scenes.forEach(scene => scene.classList.remove('is-active'));
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
  addEventListener('scroll', schedule, {passive: true});
  addEventListener('resize', schedule, {passive: true});
  reduced.addEventListener('change', schedule);
  wide.addEventListener('change', schedule);
  update();
}
