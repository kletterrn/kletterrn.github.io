(() => {
  const german = document.documentElement.lang === 'de';

  // Copy the email address
  document.querySelector('[data-copy]')?.addEventListener('click', async () => {
    const status = document.querySelector('#copy-status');
    try {
      await navigator.clipboard.writeText('davidkhaliqi05@gmail.com');
      status.textContent = german ? 'E-Mail-Adresse kopiert.' : 'Email address copied.';
    } catch {
      status.textContent = german
        ? 'Kopieren wurde blockiert. Bitte die Adresse oben markieren.'
        : 'Copying was blocked. Select the address above instead.';
    }
  });

  // Hero: the pointer pulls the two ink plates slightly out of register
  const mark = document.querySelector('.hero-mark');
  if (mark && matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
    let target = 0, shift = 0, frame = 0;
    const step = () => {
      shift += (target - shift) * .12;
      mark.style.setProperty('--dx', `${shift.toFixed(2)}px`);
      frame = Math.abs(target - shift) > .02 ? requestAnimationFrame(step) : 0;
    };
    const aim = value => { target = value; frame ||= requestAnimationFrame(step); };
    const hero = mark.closest('.hero');
    hero.addEventListener('pointermove', event => aim((event.clientX / innerWidth - .5) * 16), { passive: true });
    hero.addEventListener('pointerleave', () => aim(0));
  }

  // Case studies: mark the section being read in the table of contents
  const links = [...document.querySelectorAll('.toc a')];
  if (links.length) {
    const sections = links.map(link => document.querySelector(link.hash));
    let queued = false;
    const update = () => {
      queued = false;
      let current = 0;
      sections.forEach((section, i) => { if (section.getBoundingClientRect().top < innerHeight * .35) current = i; });
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) current = sections.length - 1;
      links.forEach((link, i) => i === current ? link.setAttribute('aria-current', 'true') : link.removeAttribute('aria-current'));
    };
    addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
    update();
  }

  // DNS case study: step through the three recorded exchanges
  const exhibit = document.querySelector('[data-packets]');
  if (exhibit) {
    const attempts = [
      ['13:24:32.192571', '13:24:36.098564', '254'],
      ['13:26:32.192571', '13:27:15.934126', '320'],
      ['13:28:32.192571', '13:28:50.022967', '150'],
    ];
    const buttons = [...exhibit.querySelectorAll('[data-attempt]')];
    const status = exhibit.querySelector('[data-packet-status]');
    const replay = exhibit.querySelector('[data-replay]');
    let active = 0, timer = 0;
    const stop = () => { clearTimeout(timer); exhibit.classList.remove('is-replaying'); replay.textContent = 'Replay the exchange'; };
    const select = index => {
      stop();
      active = index;
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
      const [request, response, length] = attempts[index];
      exhibit.querySelector('[data-request-time]').textContent = request;
      exhibit.querySelector('[data-response-time]').textContent = response;
      exhibit.querySelector('[data-response-length]').textContent = length;
      status.textContent = `Attempt ${index + 1}: a DNS query over UDP is followed by an ICMP port-unreachable message. No DNS answer is shown.`;
    };
    buttons.forEach((button, i) => button.addEventListener('click', () => select(i)));
    replay.addEventListener('click', () => {
      stop();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        status.textContent = `Attempt ${active + 1}: DNS request to the server, then ICMP port-unreachable back to the client. Motion is off in your device settings.`;
        return;
      }
      void exhibit.offsetWidth;   // restart the animation
      exhibit.classList.add('is-replaying');
      replay.textContent = 'Playing';
      status.textContent = 'A DNS query goes to UDP port 53, then an ICMP error returns to the client. The playback timing is illustrative.';
      timer = setTimeout(() => select(active), 3000);
    });
  }
})();
