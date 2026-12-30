const hero = document.querySelector('.hero');
const sky = document.querySelector('.sky');
const rows = document.querySelector('.receipt ol');
const output = document.querySelector('.total output');
const again = document.querySelector('.again');
const notes = [...document.querySelectorAll('.note')];
const still = matchMedia('(prefers-reduced-motion: reduce)');

const PLANE = '<path fill="#fff" d="M46 0-38-30-22-4z"/><path fill="#8fc9ae" d="M46 0-22-4-31 20z"/><path fill="#fff" d="M46 0-13 7-5 30z"/>';
const BALL = '<path fill="#fffef9" d="M-20-8-9-21 8-19 21-7 18 10 6 21-12 18-22 6z"/><path fill="#dedbcd" d="M-9-21-3-6-20-8zM8-19 5-3 21-7zM-3-6 5-3-4 9-22 6zM5-3 18 10 6 21-4 9z"/>';

let total = 0;
let flying = 0;

function draw(markup) {
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  group.innerHTML = markup;
  sky.append(group);
  return group;
}

function center(element) {
  const box = element.getBoundingClientRect();
  const origin = hero.getBoundingClientRect();
  return { x: box.x - origin.x + box.width / 2, y: box.y - origin.y + box.height / 2 };
}

function addRow(note) {
  const { memo, category, amount } = note.dataset;
  const row = document.createElement('li');
  row.innerHTML = '<b></b><span></span><i></i>';
  row.children[0].textContent = memo;
  row.children[1].textContent = category;
  row.children[2].textContent = `-${Number(amount).toLocaleString('vi-VN')}`;
  rows.append(row);
  return row;
}

function addTotal(note) {
  total += Number(note.dataset.amount);
  output.textContent = `${total.toLocaleString('vi-VN')}₫`;
}

async function fold(note) {
  await note.animate(
    [
      { clipPath: 'polygon(100% 50%, 0 0, 0 50%, 0 100%)', offset: 0.45 },
      { clipPath: 'polygon(100% 50%, 8% 8%, 26% 46%, 14% 92%)', transform: 'scale(.3, .9) rotate(180deg)' },
    ],
    { duration: 380, easing: 'ease-in', fill: 'forwards' },
  ).finished;
}

async function fly(note) {
  const from = center(note);
  await fold(note);
  note.style.visibility = 'hidden';
  // The row exists before the plane lands, so that the plane knows where to go.
  const row = addRow(note);
  row.style.opacity = 0;
  const to = center(row);

  const { x, y } = from;
  const dx = to.x - x;
  const dy = to.y - y;
  const side = Math.abs(dx) > Math.abs(dy);
  const path = side
    ? `M${x} ${y}C${x + dx * 0.3} ${y - 190} ${x + dx * 0.72} ${y - 230} ${x + dx * 0.6} ${y - 90}S${x + dx * 0.25} ${y - 60} ${x + dx * 0.45} ${y - 150}S${to.x + 40} ${to.y - 110} ${to.x} ${to.y}`
    : `M${x} ${y}C${x - 170} ${y + dy * 0.1} ${x - 130} ${y + dy * 0.6} ${x} ${y + dy * 0.5}S${x + 170} ${y + dy * 0.75} ${to.x} ${to.y}`;

  const id = `reveal-${notes.indexOf(note)}`;
  const trail = draw(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%"><path class="reveal" pathLength="1" stroke-dasharray="1" d="${path}"/></mask><path class="trail" mask="url(#${id})" d="${path}"/>`);
  const plane = draw(PLANE);
  plane.classList.add('plane');
  plane.style.offsetPath = `path("${path}")`;
  const timing = { duration: 1500, easing: 'cubic-bezier(.4, .1, .4, 1)', fill: 'both' };
  trail.querySelector('.reveal').animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], timing);
  await plane.animate([{ offsetDistance: '0%' }, { offsetDistance: '100%' }], timing).finished;

  plane.remove();
  row.style.opacity = '';
  row.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: 220, easing: 'ease-out' });
  addTotal(note);
  await trail.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, fill: 'forwards' }).finished;
  trail.remove();
}

async function crumple(note) {
  const { x, y } = center(note);
  await note.animate(
    [{ transform: 'none' }, { transform: 'scale(.6, .8) rotate(-4deg)' }, { transform: 'scale(.12, .5) rotate(12deg)' }],
    { duration: 300, easing: 'ease-in', fill: 'forwards' },
  ).finished;
  note.style.visibility = 'hidden';
  const ball = draw(BALL);
  ball.classList.add('ball');
  await ball.animate(
    [
      { transform: `translate(${x}px, ${y}px)`, easing: 'cubic-bezier(.2, .6, .5, 1)' },
      { transform: `translate(${x - 60}px, ${y - 90}px) rotate(-160deg)`, easing: 'cubic-bezier(.5, 0, .9, .5)' },
      { transform: `translate(${x - 150}px, ${hero.offsetHeight + 40}px) rotate(-460deg)` },
    ],
    { duration: 1000 },
  ).finished;
  ball.remove();
}

async function send(note) {
  if (note.disabled) return;
  note.disabled = true;
  flying += 1;
  const isRow = note.dataset.kind === 'row';
  if (still.matches) {
    note.style.visibility = 'hidden';
    if (isRow) {
      addRow(note);
      addTotal(note);
    }
  } else {
    await (isRow ? fly(note) : crumple(note));
  }
  flying -= 1;
  again.hidden = flying > 0 || notes.some((other) => !other.disabled);
}

for (const note of notes) note.addEventListener('click', () => send(note));

again.addEventListener('click', () => {
  again.hidden = true;
  total = 0;
  output.textContent = '0₫';
  rows.replaceChildren();
  for (const note of notes) {
    note.getAnimations().forEach((animation) => animation.cancel());
    note.disabled = false;
    note.style.visibility = '';
  }
  notes[0].focus({ preventScroll: true });
});

// The first one leaves by itself, to show that they can be pressed.
new IntersectionObserver((entries, observer) => {
  if (!entries[0].isIntersecting) return;
  observer.disconnect();
  if (!still.matches) setTimeout(() => send(notes.at(-1)), 900);
}, { threshold: 0.5 }).observe(document.querySelector('.receipt'));

const tabs = [...document.querySelectorAll('[role="tab"]')];

function openTab(next) {
  for (const tab of tabs) {
    const selected = tab === next;
    tab.setAttribute('aria-selected', selected);
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
  }
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => openTab(tab));
  tab.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    openTab(next);
    next.focus();
  });
});

for (const item of document.querySelectorAll('.keys li')) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const code = item.querySelector('.key');
  const button = item.querySelector('.copy');
  code.textContent = key;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(key);
      button.textContent = 'Copied';
    } catch {
      // Without clipboard access, show the whole key and select it.
      code.style.cssText = 'white-space: normal; overflow-wrap: anywhere';
      getSelection().selectAllChildren(code);
      button.textContent = 'Selected';
    }
  });
}
