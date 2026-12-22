import { initializeModuleHighlight } from './module-highlight.js';

export function initializeProjectTour(root = document, browser = root.defaultView) {
  const dialog = root.getElementById('project-tour');
  if (typeof dialog?.showModal !== 'function') return;

  const slides = [...dialog.querySelectorAll('[data-tour-slide]')];
  const dots = [...dialog.querySelectorAll('[data-tour-go]')];
  const viewport = root.getElementById('tour-slides');
  const sources = root.getElementById('tour-sources');
  const previous = root.getElementById('tour-prev');
  const next = root.getElementById('tour-next');
  const play = root.getElementById('tour-play');
  const reopen = root.getElementById('tour-open');
  const counter = root.getElementById('tour-counter');
  let index = 0, timer, hovering = false, reading = false, playWhileHovered = false;
  let paused = browser.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function translate() {
    const chinese = root.documentElement.lang === 'zh-CN';
    for (const el of dialog.querySelectorAll('[data-en]')) el.textContent = chinese ? el.dataset.zh : el.dataset.en;
    for (const img of viewport.querySelectorAll('[data-alt-en]')) img.alt = chinese ? img.dataset.altZh : img.dataset.altEn;
  }
  function schedule() {
    browser.clearTimeout(timer);
    if (dialog.open && !paused && (!hovering || playWhileHovered) && !reading && !root.hidden) {
      timer = browser.setTimeout(() => show(index + 1), 3000);
    }
  }
  function show(position) {
    index = position % slides.length;
    slides.forEach((slide, i) => { slide.hidden = i !== index; });
    dots.forEach((dot, i) => dot.setAttribute('aria-current', i === index ? 'step' : 'false'));
    previous.disabled = index === 0;
    counter.textContent = `${index + 1} / ${slides.length}`;
    viewport.scrollTop = 0;
    schedule();
  }
  function updatePlayback() {
    play.setAttribute('aria-label', paused ? 'Play slideshow' : 'Pause slideshow');
    play.toggleAttribute('data-paused', paused);
    schedule();
  }
  function open() {
    translate();
    dialog.showModal();
    hovering = browser.matchMedia('(hover: hover)').matches && dialog.matches(':hover');
    playWhileHovered = false;
    reading = false;
    show(0);
  }
  previous.addEventListener('click', () => show(index - 1));
  next.addEventListener('click', () => show(index + 1));
  dots.forEach((dot, i) => dot.addEventListener('click', () => show(i)));
  dialog.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowRight') show(index + 1);
    else if (event.key === 'ArrowLeft' && index > 0) show(index - 1);
    else return;
    event.preventDefault();
  });
  play.addEventListener('click', () => {
    paused = !paused;
    playWhileHovered = !paused && hovering;
    updatePlayback();
  });
  function setHover(event, inside) {
    if (event.pointerType === 'touch' || hovering === inside) return;
    hovering = inside;
    playWhileHovered = false;
    schedule();
  }
  // Native backdrops can retarget pointer events to the dialog itself.
  function trackPointer(event) {
    const rect = dialog.getBoundingClientRect();
    setHover(event, event.clientX >= rect.left && event.clientX < rect.right && event.clientY >= rect.top && event.clientY < rect.bottom);
  }
  dialog.addEventListener('pointerenter', trackPointer);
  dialog.addEventListener('pointermove', trackPointer);
  dialog.addEventListener('pointerleave', event => setHover(event, false));
  sources.addEventListener('toggle', event => {
    reading = event.newState === 'open';
    schedule();
  });
  root.addEventListener('visibilitychange', schedule);
  root.addEventListener('arviva-language-change', translate);
  root.getElementById('tour-close').addEventListener('click', () => dialog.close());
  root.getElementById('tour-choose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    sources.hidePopover?.();
    browser.clearTimeout(timer);
    if (root.activeElement === root.body) root.getElementById('project-heading')?.focus({preventScroll:true});
  });
  reopen.hidden = false;
  reopen.addEventListener('click', open);
  updatePlayback();
  if (browser.performance?.getEntriesByType('navigation')[0]?.type !== 'back_forward') open();
  return dialog;
}

if (typeof document !== 'undefined') {
  const tour = initializeProjectTour();
  // Keep the full three-second deep-link highlight visible after the modal closes.
  if (tour?.open) tour.addEventListener('close', () => initializeModuleHighlight(), { once: true });
  else initializeModuleHighlight();
}
