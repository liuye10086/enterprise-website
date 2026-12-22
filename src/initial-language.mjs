import { LANGUAGE_KEY, applyDocumentLanguage, createTranslationCache, translatedAttributes, translateText } from './i18n.js';

// Only include translations used by this page. The templates emit escaped text
// and double-quoted attributes via escapeHtml. Browsers decode these on parse.
function pageTranslations(html) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: '\u00a0' };
  const fields = new RegExp(`>([^<>]+)<|\\s(?:${translatedAttributes.join('|')}|content)="([^"]+)"`, 'g');
  const pairs = new Map();
  for (const [, text, attribute] of html.matchAll(fields)) {
    const source = (text ?? attribute).replace(/\r\n?/g, '\n').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, key) => entities[key]);
    const translated = translateText(source, 'zh-CN');
    if (source !== translated) pairs.set(source, translated);
  }
  return JSON.stringify([...pairs]).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
}

// Translate the title immediately, then the body as soon as parsing finishes,
// before deferred modules run. English and no-script visits never hide the body.
function prepare(key, pairs, createCache, apply, attributes) {
  const html = document.documentElement;
  try {
    if (localStorage.getItem(key) !== 'zh-CN') return;
  } catch { return; }
  const dictionary = new Map(pairs);
  // Pass the original English nodes to the live translator for switching back.
  document.arvivaInitialText = new WeakMap();
  const resolve = createCache(value => dictionary.get(value) ?? value, document.arvivaInitialText);
  const paint = () => apply(document, 'zh-CN', resolve, attributes);
  paint();
  document.addEventListener('readystatechange', () => {
    try { paint(); } finally { html.removeAttribute('data-locale-pending'); }
  }, { once: true });
  html.setAttribute('data-locale-pending', '');
}

export function withInitialLanguage(html) {
  const style = '<style>html[data-locale-pending] body{display:none}</style>';
  const script = `<script>(${prepare})(${JSON.stringify(LANGUAGE_KEY)},${pageTranslations(html)},${createTranslationCache},${applyDocumentLanguage},${JSON.stringify(translatedAttributes)})</script>`;
  return html.replace('</title>', () => '</title>' + style + script);
}
