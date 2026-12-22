import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('dist');
const routes = ['/home','/about','/intelligent','/drug-design','/investors','/news','/contact'];
const articleIds = ['3099692','7224','7114','7062','7050'];
const articleRoutes = ['recruitment-join-us-to-redefine-medicine','glp-1-the-key-behind-weight-loss','gut-microbiota-and-feeding-behavior','alzheimers-disease-pathogenesis','alzheimers-drug-development-pipeline-2025'].map(slug => '/news/'+slug);
const pageFile = route => path.join(root, route.endsWith('.html') ? route : route + '/index.html');

test('retired product pages and the standalone introduction URL stay out of the web build', async () => {
  for (const route of ['/plans', '/prediction-platform', '/research-platform', '/research-access', '/research-entry', '/research-workspace', '/research-demo.html', '/research-introduction.html']) {
    await assert.rejects(access(pageFile(route)), {code: 'ENOENT'}, route);
  }
  for (const file of ['checkout.css', 'checkout.js', 'locale-checkout-zh.mjs']) {
    await assert.rejects(access(path.join(root, file)), {code: 'ENOENT'}, file);
  }
});

test('only the project chooser embeds all six bilingual slides, with just the seven referenced images', async () => {
  const medicine = await readFile(pageFile('/intelligent'), 'utf8');
  const dialog = medicine.match(/<dialog[^>]*id="project-tour"[^>]*>[\s\S]*?<\/dialog>/)?.[0]?.replace(/\?v=[0-9a-f]{16}(?=")/g, '');
  assert.ok(dialog, 'the project chooser needs its introduction dialog');
  const original = await readFile('docs/research-introduction.html', 'utf8');
  assert.equal(dialog.includes('\r'), false, 'the generated project tour must use LF on every platform');
  const slides = original.replaceAll('\r\n', '\n').match(/<section class="tour-slide"[^>]*>[\s\S]*?<\/section>/g);
  assert.equal(slides.length, 6);
  for (const slide of slides) {
    assert.ok(dialog.includes(slide.match(/<div class="tour-copy">[\s\S]*?<\/div>\s*<\/div>/)[0]));
    for (const [image] of slide.matchAll(/<img [^>]+>/g)) {
      assert.ok(dialog.includes(image.replace('../src/assets/', '/assets/')));
    }
  }
  assert.equal((dialog.match(/data-tour-slide\b/g) || []).length, 6);
  assert.equal((dialog.match(/data-tour-go=/g) || []).length, 6);
  assert.match(dialog, /data-language-toggle/);
  assert.match(dialog, /id="tour-choose"/);
  assert.match(medicine, /id="tour-open"/);
  assert.doesNotMatch(dialog, /\.\.\/src\/|<script|<iframe|In development/);
  const files = JSON.parse(await readFile(path.join(root, '.build-manifest.json'), 'utf8'));
  const images = [...dialog.matchAll(/src="\/(assets\/research\/[^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(images).size, 7);
  assert.deepEqual(files.filter(file => file.startsWith('assets/research/')), images.sort());
  for (const image of images) assert.deepEqual(await readFile(path.join(root, image)), await readFile(path.join('src', image)));
  for (const file of files.filter(file => file.endsWith('.html') && file !== 'intelligent/index.html')) {
    assert.doesNotMatch(await readFile(path.join(root, file), 'utf8'), /project-tour|data-tour-slide|assets\/research\//, file);
  }
});

test('website figures show only artwork and the third slide pairs Nature and Science without labels', async () => {
  const html = await readFile(pageFile('/intelligent'), 'utf8');
  const panels = [...html.matchAll(/<figure class="tour-visual">([\s\S]*?)<\/figure>/g)].map(match => match[1].replace(/\?v=[0-9a-f]{16}(?=")/g, ''));
  assert.equal(panels.length, 6);
  for (const panel of panels) {
    assert.ok(!panel.includes('<figcaption'), 'no caption area below the image');
    assert.equal(panel.replace(/<[^>]+>/g, '').trim(), '', 'no extra text or dates below images');
  }
  assert.deepEqual(panels.map(panel => (panel.match(/<img /g) || []).length), [1, 1, 2, 1, 1, 1]);
  assert.deepEqual([...panels[2].matchAll(/src="\/assets\/research\/([^"]+)"/g)].map(m => m[1]),
    ['nature-2026-10-15.png', 'science-2026-09-03.jpg']);
  const sources = html.match(/<ol id="tour-sources"[^>]*>([\s\S]*?)<\/ol>/)?.[1];
  assert.ok(sources?.includes('Pérez et al.') && sources.includes('CC BY 4.0'));
  assert.ok(sources.includes('Maayan Harel') && sources.includes('AAAS') && sources.includes('Philip Hubbard'));
  assert.match(html, /popovertarget="tour-sources"/);
});

test('the current homepage and news theme ships without obsolete background copies', async () => {
  const files = JSON.parse(await readFile(path.join(root, '.build-manifest.json'), 'utf8'));
  assert.ok(files.includes('assets/images/ai-biomed-hero-v1.png'));
  for (const file of ['33316492.png', 'template-backgrounds/home-51444596.jpg', '33314051.jpg']) {
    assert.ok(!files.includes('assets/images/' + file), file);
  }
});

test('all site routes are independently generated with navigation', async () => {
  for (const route of ['/', '/404.html', ...routes, ...articleRoutes]) {
    const html = await readFile(pageFile(route), 'utf8');
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<nav/);
    assert.match(html, /<main id="main-content"/);
    assert.match(html, /Arviva Therapeutics/);
    assert.match(html, /href="\/home"[^>]*>Home Page<\/a>/);
    assert.doesNotMatch(html, /href="\/(?:sy|gywm|kyfw|ythpt|tzzzq|xwzx|lxwm|newsinfo)(?:[/?#"])/);
    for (const section of routes) assert.ok(html.includes(`href="${section}"`), `${route} links to ${section}`);
    if (route.startsWith('/news/')) assert.match(html, /href="\/news" aria-current="page"/);
    else if (routes.includes(route)) assert.ok(html.includes(`href="${route}" aria-current="page"`));
  }
});

test('every page can display the saved language before main.js loads', async () => {
  for (const route of ['/', '/404.html', '/profile', ...routes, ...articleRoutes]) {
    const html = await readFile(pageFile(route), 'utf8');
    assert.ok(html.indexOf('arviva.language') >= 0 && html.indexOf('arviva.language') < html.indexOf('<body'), route);
    assert.ok(html.includes('data-locale-pending') && html.includes('首页'), route);
    assert.ok(html.includes('<span>EN</span><span>ZH</span>'), route);
  }
  assert.ok((await readFile(pageFile('/prediction-demo.html'), 'utf8')).includes('aria-label="Switch to Chinese">ZH</button>'));
});

test('home is also available at root and legacy content pages are not generated', async () => {
  const home = await readFile(pageFile('/home'), 'utf8');
  assert.equal(await readFile(pageFile('/'), 'utf8'), home);
  for (const legacy of ['/sy','/gywm','/kyfw','/ythpt','/tzzzq','/xwzx','/lxwm',...articleIds.map(id => `/newsinfo/${id}.html`)]) {
    await assert.rejects(access(pageFile(legacy)), {code: 'ENOENT'});
  }
});

test('both products have direct links independent of JavaScript and login state', async () => {
  const medicine = await readFile(pageFile('/intelligent'), 'utf8');
  assert.match(medicine, /<title>Super Intelligent Medicine \|/);
  assert.doesNotMatch(medicine, /class="company-name"|class="medicine-intro"|class="module-note"/);
  assert.equal((medicine.match(/class="medicine-module"/g) || []).length, 2);
  assert.doesNotMatch(medicine, /功能开发中/);
  const researchCard = medicine.match(/<article[^>]*id="research-platform"[\s\S]*?<\/article>/)[0];
  const predictionCard = medicine.match(/<article[^>]*id="prediction-platform"[\s\S]*?<\/article>/)[0];
  assert.match(researchCard, /<a [^>]*href="https:\/\/research\.arvivatherap\.com\/"/);
  assert.match(predictionCard, /<a [^>]*href="\/prediction-platform"/, 'Without JavaScript the serving environment selects the public Prediction target');
  assert.match(predictionCard, /data-product-link="module-02"/);
  assert.doesNotMatch(medicine, /data-product-open|data-product-status|Sign in required|Sign in to open|Log in to continue/);
  assert.doesNotMatch(medicine, /data-access-dialog|data-access-trial|data-access-upgrade|data-demo-grant|1 free trial|Separate product access/);
  assert.ok(researchCard.includes('<h2 id="module-01-title">Research Platform</h2>'));
  assert.ok(medicine.includes('<h2 id="module-02-title">Prediction Platform</h2>'));
  assert.doesNotMatch(medicine, /href="https:\/\/www\.(?:google|baidu)\.com/);
  await assert.doesNotReject(access(path.join(root,'access.js')));
  await assert.doesNotReject(access(path.join(root,'access-state.js')));
});

test('drug design retains the selected archived platforms', async () => {
  const design = await readFile(pageFile('/drug-design'), 'utf8');
  assert.match(design, /<title>Innovative Drug Design \|/);
  const archive = JSON.parse(await readFile('backup/2026-10-10/pages/ythpt.json', 'utf8'));
  const visibleDesign = design.replace(/<[^>]*>/g, ' ').replaceAll('&amp;', '&').replace(/\s+/g, ' ');
  assert.ok(visibleDesign.includes(archive.text.split('\n\n')[0]), 'preserves the archived R&D introduction');
  const platforms = archive.text.split('\n\n').find(block => block.startsWith('Compound Discovery')).split('\n');
  assert.equal(platforms.length, 12);
  for (const platform of platforms.slice(0, 6)) assert.ok(!visibleDesign.includes(platform), `removes ${platform}`);
  for (const platform of platforms.slice(6)) assert.ok(visibleDesign.includes(platform), `preserves ${platform}`);
  assert.deepEqual([...design.matchAll(/class="design-platform-number" aria-hidden="true">(\d+)<\/span>/g)].map(match => match[1]), ['01', '02', '03', '04', '05', '06']);
  for (const heading of ['Headquarters Overview', 'Strategic Focus', 'Production Management']) assert.ok(visibleDesign.includes(heading));
  assert.doesNotMatch(design, /class="development-page"|<h2[^>]*>In development<\/h2>/);
  const all = await Promise.all(routes.map(route => readFile(pageFile(route), 'utf8')));
  assert.doesNotMatch(all.join(''), /-52791|2000000663|website\.xin|wezhan\.cn|video\.wanwang/);
  assert.doesNotMatch(all.join(''), /R &amp; D Innovation|Integration platform/);
});

test('Prediction preview ships on its own and the archived slides retain all their images', async () => {
  const prediction = await readFile(path.join(root, 'prediction-demo.html'), 'utf8');
  assert.match(prediction, /Prediction Platform/);
  assert.doesNotMatch(prediction, /project-tour|research-start|research-access-dialog/);
  const tour = await readFile('docs/research-introduction.html', 'utf8');
  const images = new Set(tour.match(/\.\.\/src\/assets\/research\/[a-z0-9-]+\.(?:png|jpg)/g));
  assert.equal(images.size, 7);
  for (const image of images) await access(path.resolve('docs', image));
});

test('every rendered internal link and media reference resolves locally', async () => {
  for (const route of [...routes, ...articleRoutes]) {
    const html = await readFile(pageFile(route), 'utf8');
    const refs = [...html.matchAll(/(?:src|href|poster)="(\/[^"#?]*)[^" ]*"/g)].map(match => match[1]);
    for (const ref of refs) {
      // The preview server redirects the public Prediction link to its local demo.
      const target = ref === '/prediction-platform' ? '/prediction-demo.html' : ref;
      const filename = path.extname(target) ? path.join(root, target) : pageFile(target);
      await assert.doesNotReject(access(filename), `${route} refers to missing ${ref}`);
    }
  }
});

test('home includes local playable videos and contact action explains the email draft', async () => {
  const home = await readFile(pageFile('/home'), 'utf8');
  assert.equal((home.match(/<video\b/g) || []).length, 3);
  assert.equal((home.match(/<video\b[^>]*preload="none"[^>]*poster="\/assets\/images\/[^"]+"/g) || []).length, 3,
    'display the three posters without downloading videos before playback');
  const contact = await readFile(pageFile('/contact'), 'utf8');
  assert.match(contact, /Open email draft/);
  assert.match(contact, /Nothing is sent automatically/);
});

test('research topic links identify their module while the general platform link stays unqualified', async () => {
  const home = await readFile(pageFile('/home'), 'utf8');
  for (const title of ['Analyze research data:', 'Draft SCI research papers:', 'Draft theses and dissertations:']) {
    assert.ok(home.includes(`<a class="research-topic-link" href="/intelligent#research-platform"><strong>${title}</strong></a>`));
  }
  assert.match(home, /class="text-link" href="\/intelligent">Explore the Research Platform/);
  const medicine = await readFile(pageFile('/intelligent'), 'utf8');
  assert.match(medicine, /<article class="medicine-module" id="research-platform" aria-labelledby="module-01-title">/);
  assert.match(medicine, /<article class="medicine-module" id="prediction-platform" aria-labelledby="module-02-title">/);
});
