import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';

test('retired trial endpoints are unavailable and old page links open the corresponding project', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arviva-research-http-'));
  let server;
  try {
    await mkdir(path.join(root, 'plans'));
    await writeFile(path.join(root, 'plans', 'index.html'), 'Prediction checkout');
    const config = { origin: 'http://127.0.0.1', secureCookies: false, trustProxy: false };
    server = createApp({ config, auth: {}, mailer: { ready: false, development: false }, root });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    config.origin = base;
    for (const [url, method] of [['/api/research/access', 'GET'], ['/api/research/trial', 'POST']]) {
      for (const cookie of ['', 'arviva_session=unused']) {
        const response = await fetch(base + url, { method, headers: { Origin: base, 'Content-Type': 'application/json', Cookie: cookie },
          body: method === 'POST' ? '{}' : undefined });
        assert.equal(response.status, 404);
        assert.equal((await response.json()).error, 'not_found');
      }
    }

    for (const route of ['/research-platform', '/research-entry', '/research-access/', '/research-workspace/index.html', '/research-demo.html?lang=zh-CN', '/plans', '/plans/?product=module-01', '/plans/index.html?lang=en&product=module-01']) {
      for (const method of ['GET', 'HEAD']) {
        const response = await fetch(base + route, {method, redirect: 'manual'});
        assert.equal(response.status, 302);
        assert.equal(response.headers.get('location'), 'https://research.arvivatherap.com/');
      }
    }
    const prediction = await fetch(base + '/research-demo.html?platform=prediction', {redirect:'manual'});
    assert.equal(prediction.headers.get('location'), '/prediction-demo.html');
    for (const path of ['/plans', '/plans/', '/plans/index.html']) {
      for (const method of ['GET', 'HEAD']) {
        const response = await fetch(base + path + '?product=module-02&next=https://example.invalid', { method, redirect:'manual' });
        assert.equal(response.status, 302);
        assert.equal(response.headers.get('location'), 'https://thesis.arvivatherap.com/');
        assert.equal(response.headers.get('cache-control'), 'no-store');
      }
    }
    const unknown = await fetch(base + '/plans?product=https://example.invalid', {redirect:'manual'});
    assert.equal(unknown.headers.get('location'), '/intelligent');
  } finally {
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    await rm(root, { recursive: true, force: true });
  }
});
