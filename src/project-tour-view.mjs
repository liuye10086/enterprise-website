import { readFile } from 'node:fs/promises';

export async function renderProjectTour(languageToggle) {
  // The archived presentation owns the copy, figures and attributions. Keep its
  // standalone scripts, styles and retired workspace controls out of the site.
  const html = await readFile(new URL('../docs/research-introduction.html', import.meta.url), 'utf8');
  const slides = html.replaceAll('\r\n', '\n').match(/<section class="tour-slide" data-tour-slide\b[^>]*>[\s\S]*?<\/section>/g);
  if (slides?.length !== 6) throw new Error('Expected six slides in research-introduction.html');
  const dots = slides.map((_, i) => `<button class="tour-dot" type="button" data-tour-go="${i}" aria-label="Show slide ${i + 1}"></button>`);
  return `<button class="tour-launch" id="tour-open" type="button" aria-haspopup="dialog" aria-controls="project-tour" hidden>
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="15" rx="2"/><path d="M8 22h8m-4-4v4m-2-15 5 3.5-5 3.5z"/></svg>
    <span>View project introduction</span>
  </button>
  <dialog class="project-tour" id="project-tour" aria-labelledby="tour-title">
    <div class="tour-top">
      <h2 id="tour-title">Research overview</h2>
      ${languageToggle}
      <button id="tour-close" type="button" aria-label="Close introduction" autofocus>×</button>
    </div>
    <div class="tour-stage">
      <button class="tour-arrow" id="tour-prev" type="button" aria-label="Previous slide" disabled>‹</button>
      <div class="tour-slides" id="tour-slides" data-no-translate>
        ${slides.join('\n').replaceAll('../src/assets/research/', '/assets/research/')}
      </div>
      <button class="tour-arrow" id="tour-next" type="button" aria-label="Next slide">›</button>
    </div>
    <div class="tour-bottom">
      <div class="tour-progress">
        <button id="tour-play" type="button" aria-label="Pause slideshow"></button>
        <span id="tour-counter" translate="no">1 / ${slides.length}</span>
        <nav class="tour-dots" aria-label="Introduction slides">${dots.join('')}</nav>
      </div>
      <button id="tour-choose" type="button"><span>Choose a project</span><span aria-hidden="true">→</span></button>
    </div>
  </dialog>`;
}
