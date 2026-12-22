import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server/app.mjs';

const read = path => readFile('dist/' + path, 'utf8');
const digest = async path => createHash('sha256').update(await readFile('dist' + path)).digest('hex').slice(0, 16);
const versioned = /^(\/[^?]+)\?v=([0-9a-f]{16})$/;

async function fixture(t) {
  const server = createApp({
    root: 'dist', config: {production: true, origin: 'https://arvivatherap.com'},
    auth: {getSession: async () => ({authenticated:false})}, mailer: {ready:false},
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return (path, options) => fetch('http://127.0.0.1:' + server.address().port + path, options);
}

test('pages share exact content versions for logo, media, styles and imported modules', async () => {
  const files = JSON.parse(await read('.build-manifest.json'));
  const checked = new Set();
  const verify = async url => {
    if (checked.has(url)) return;
    const match = url.match(versioned);
    assert.ok(match, url);
    assert.equal(match[2], await digest(match[1]), url);
    checked.add(url);
  };
  for (const file of files.filter(f => f.endsWith('.html') && f !== 'prediction-demo.html')) {
    const html = await read(file);
    const refs = [...html.matchAll(/\b(?:src|href|poster)="(\/(?:assets\/[^"]+|[^"/]+\.(?:css|m?js)(?:\?[^"]*)?))"/g)].map(m => m[1]);
    const logos = refs.filter(ref=>ref.includes('33300796.jpg'));
    assert.ok(logos.length >= 2 && new Set(logos).size === 1, file);
    assert.equal(refs.filter(url => url === '/runtime-config.js').length, 1, file);
    for (const ref of refs) if (ref !== '/runtime-config.js') await verify(ref);
    const imports = JSON.parse(html.match(/<script type="importmap">(.+?)<\/script>/)?.[1] ?? '{}').imports;
    assert.ok(imports && !imports['/runtime-config.js']);
    for (const [key, url] of Object.entries(imports)) {
      assert.equal(url.split('?')[0], key);
      assert.ok(refs.includes(url), key + ' must be preloaded or loaded directly');
    }
    for (const script of refs.filter(url=>/\.m?js\?/.test(url))) {
      const source = await read(script.slice(1).split('?')[0]);
      for (const [, name] of source.matchAll(/from '\.\/([^']+)'/g)) {
        if (name !== 'runtime-config.js') assert.ok(imports['/' + name], script + ' needs ' + name);
      }
    }
  }
  const css = await read('brand-theme.css');
  const home = await read('home/index.html');
  for (const [, url] of css.matchAll(/url\('([^']+)'\)/g)) {
    await verify(url);
    assert.ok(home.includes('href="' + url + '"'), 'hero preload and CSS must reuse one response');
  }
  assert.ok(checked.size >= 60);
});

test('only currently versioned static assets can be reused without a network round trip', async t => {
  const request = await fixture(t);
  for (const path of ['/main.js', '/styles.css', '/locale-site-zh.mjs', '/assets/images/33300796.jpg']) {
    const url = path + '?v=' + await digest(path);
    const response = await request(url, {method:'HEAD'});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable', url);
    for (const suffix of ['', '?v=0000000000000000']) {
      const fallback = await request(path + suffix, {method:'HEAD'});
      assert.equal(fallback.headers.get('cache-control'), 'no-cache');
    }
  }
});

test('returning to a public page reuses its HTML while account state and runtime stay live', async t => {
  const request = await fixture(t);
  const about = await request('/about');
  assert.equal(about.headers.get('cache-control'), 'private, max-age=60, must-revalidate');
  const etag = about.headers.get('etag');
  assert.ok(etag);
  const same = await request('/about', {headers:{'If-None-Match':etag}});
  assert.equal(same.status, 304);
  assert.equal(await same.text(), '');
  assert.equal((await request('/home', {headers:{'If-None-Match':etag}})).status, 200);
  for (const url of ['/runtime-config.js','/api/session','/runtime-config.js?v=0123456789abcdef']) {
    const response = await request(url, {headers:{'If-None-Match':'*'}});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await request('/profile')).headers.get('cache-control'), 'no-cache');
});
