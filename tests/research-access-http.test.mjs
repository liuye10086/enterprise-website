import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.mjs';

test('legacy Research API retains session and method checks while old page links open PaperAssist', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arviva-research-http-'));
  let server, trialCalls = 0, unavailable = false;
  const serverNow = '2026-10-19T12:00:00.000Z';
  const states = {
    signedOut: { authenticated: false, access: 'signed-out', trialExpiresAt: null, serverNow },
    unused: { authenticated: true, access: 'trial-available', trialExpiresAt: null, serverNow },
    used: { authenticated: true, access: 'trial-used', trialExpiresAt: null, serverNow },
    paid: { authenticated: true, access: 'paid', trialExpiresAt: null, serverNow },
    trial: { authenticated: true, access: 'trial', trialExpiresAt: '2026-10-19T12:15:00.000Z', serverNow },
  };
  const auth = {
    getResearchAccess: async token => { if (unavailable) throw new Error('database unavailable'); return states[token] ?? states.signedOut; },
    startResearchTrial: async token => {
      trialCalls++;
      if (token !== 'unused') throw Object.assign(new Error('Sign in first.'), { status: 401, code: 'AUTH_REQUIRED' });
      return { ...states.trial, url: '/research-workspace' };
    },
  };
  try {
    await mkdir(path.join(root, 'plans'));
    await writeFile(path.join(root, 'plans', 'index.html'), 'Prediction checkout');
    const config = { origin: 'http://127.0.0.1', secureCookies: false, trustProxy: false };
    server = createApp({ config, auth, mailer: { ready: false, development: false }, root });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    config.origin = base;
    const post = (headers = {}, body = '{}') => fetch(base + '/api/research/trial', { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', Cookie: 'arviva_session=unused', ...headers }, body });
    for (const [token, state] of Object.entries(states)) {
      const response = await fetch(base + '/api/research/access', { headers: { Cookie: `arviva_session=${token}` } });
      assert.equal(response.status, 200, 'access state endpoint must exist');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await response.json(), state);
    }
    assert.equal(trialCalls, 0, 'GET access never consumes a trial');
    assert.equal((await fetch(base + '/api/research/access', { method: 'POST' })).status, 405);
    assert.equal((await fetch(base + '/api/research/trial')).status, 405);
    assert.equal((await post({ Origin: 'https://research.arvivatherap.com' })).status, 403);
    assert.equal((await post({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await post({ 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await post({}, '[]')).status, 400);
    assert.equal((await post({}, JSON.stringify({ data: 'x'.repeat(5000) }))).status, 413);
    assert.equal(trialCalls, 0, 'invalid requests never invoke the trial mutation');
    assert.deepEqual(await (await post()).json(), { ...states.trial, url: '/research-workspace' });
    assert.equal((await post({ Cookie: '' })).status, 401);

    for (const route of ['/research-platform', '/research-entry', '/research-access/', '/research-workspace/index.html', '/research-demo.html?lang=zh-CN', '/plans', '/plans/?product=module-01', '/plans/index.html?lang=en&product=module-01']) {
      for (const method of ['GET', 'HEAD']) {
        const response = await fetch(base + route, {method, redirect: 'manual'});
        assert.equal(response.status, 302);
        assert.equal(response.headers.get('location'), 'https://research.arvivatherap.com/');
      }
    }
    const prediction = await fetch(base + '/research-demo.html?platform=prediction', {redirect:'manual'});
    assert.equal(prediction.headers.get('location'), '/prediction-demo.html');
    const plans = await fetch(base + '/plans?product=module-02', {redirect:'manual'});
    assert.equal(plans.status, 200);
    assert.equal(await plans.text(), 'Prediction checkout');
    unavailable = true;
    assert.equal((await fetch(base+'/api/research/access')).status, 503);
  } finally {
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    await rm(root, { recursive: true, force: true });
  }
});
