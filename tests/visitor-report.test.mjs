import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { collectVisits, formatReport } from '../server/visitor-stats.mjs';
import { describeNetwork, loadGeolocation } from '../server/visitor-geo.mjs';
import { sendReport } from '../scripts/visitor-report.mjs';

const now = new Date('2026-01-02T01:00:00Z');
const browser = 'Mozilla/5.0 (Windows NT 10.0) Firefox/130.0';
function line({ time = '01/Jan/2026:12:00:00 +0800', ip = '192.0.2.1',
  request = 'GET /runtime-config.js HTTP/2.0', status = 200,
  ref = 'https://arvivatherap.com/main.js', agent = browser } = {}) {
  return `${ip} - - [${time}] "${request}" ${status} 39 "${ref}" "${agent}"\n`;
}

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arviva-visitors-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'access.log');
}

test('network descriptions only expose region and provider, prefer Chinese and avoid repeated names', () => {
  const city = {
    country: { names: { en: 'Singapore', 'zh-CN': '新加坡' } },
    city: { names: { en: 'Singapore' } }, location: { latitude: 10, longitude: 20 },
  };
  assert.deepEqual(describeNetwork(city, { autonomous_system_organization: 'Example Network' }),
    { region: '新加坡', network: 'Example Network' });
  assert.deepEqual(describeNetwork({
    country: { names: { en: 'China', 'zh-CN': '中国' } },
    subdivisions: [{ names: { 'zh-CN': '广东' } }], city: { names: { 'zh-CN': '深圳' } },
  }, null), { region: '中国 · 广东 · 深圳', network: undefined });
});

test('unavailable or invalid offline databases do not prevent a report', async t => {
  const dir = path.dirname(await fixture(t));
  assert.equal(await loadGeolocation(dir), null);
  await writeFile(path.join(dir, 'city.mmdb'), 'invalid');
  await writeFile(path.join(dir, 'asn.mmdb'), 'invalid');
  assert.equal(await loadGeolocation(dir), null);
});

test('only yesterday in Beijing is reported across log rotation and UTC year boundaries', async t => {
  const log = await fixture(t);
  await writeFile(log, line({ time: '01/Jan/2026:16:00:00 +0000' }) + line());
  await writeFile(log + '.1', line({ time: '31/Dec/2025:16:00:00 +0000' }) +
    line({ agent: 'Mozilla/5.0 AppleWebKit/605.1 Safari/605.1' }) +
    line({ ip: '2001:db8::42', ref: 'https://arvivatherap.com/home?secret=hidden' }));
  await writeFile(log + '.2.gz', gzipSync(line({ time: '31/Dec/2025:15:59:59 +0000' }) +
    line({ time: '26/Dec/2025:00:00:00 +0800' }) + line({ time: '25/Dec/2025:23:59:59 +0800' })));
  await writeFile(log + '.bak', line({ ip: '192.0.2.100' }));
  const day = await collectVisits(log, now);
  assert.equal(day.date, '2026-01-01');
  assert.equal(day.ips, 2);
  assert.equal(day.loads, 4);
  assert.equal(day.initialized, 0);
  const report = formatReport(day);
  assert.match(report.subject, /2026-01-01/);
  assert.match(report.text, /北京时间/);
  assert.match(report.text, /离线库不可用/);
  assert.doesNotMatch(JSON.stringify({ day, report }), /2025-12|近 7|七天|192\.0\.2|2001:db8|Mozilla|secret=|hidden|位访客/);
});

test('only successful browser loads from the main site count, with zero distinct from missing data', async t => {
  const log = await fixture(t);
  await writeFile(log, [
    { request: 'GET /home HTTP/1.1' }, { request: 'GET /api/session HTTP/2.0' },
    { request: 'HEAD /runtime-config.js HTTP/1.1' }, { request: 'GET /styles.css HTTP/1.1' },
    { status: 404 }, { status: 308 }, { agent: 'curl/8.0' }, { agent: '-' },
    { agent: browser + ' Googlebot/2.1' }, { agent: browser + ' HeadlessChrome/90.0' },
    { agent: browser + ' UptimeRobot' }, { agent: browser + ' facebookexternalhit/1.1' },
    { ref: '-' }, { ref: 'https://research.arvivatherap.com/main.js' },
    { ref: 'https://arvivatherap.com.example.org/home' }, { ref: 'https://arvivatherap.com@evil.test/' },
  ].map(line).join('') + 'invalid line\n');
  const day = await collectVisits(log, now);
  assert.equal(day.ips, 0);
  assert.equal(day.loads, 0);
  assert.match(formatReport(day).text, /未观察到/);
});

function session(second, page = '/home', options = {}) {
  return line({ time: '01/Jan/2026:12:00:' + second + ' +0800',
    request: 'GET /api/session HTTP/2.0', ref: 'https://arvivatherap.com' + page, ...options });
}

test('initialization and multiple pages require separate loads, same IP and browser, and same-site sessions', async t => {
  const log = await fixture(t);
  await writeFile(log, session('05') + session('05') + line() + session('11', '/about?private=yes') +
    line({ ip: '192.0.2.2' }) + session('02', '/', { ip: '192.0.2.3' }) +
    line({ ip: '192.0.2.4', agent: browser + ' mobile' }) +
    session('04', '/', { ip: '192.0.2.4', agent: browser + ' different' }) +
    session('03', '/api/auth', { ip: '192.0.2.4', agent: browser + ' mobile' }) +
    session('04', '/plans?product=module-02', { ip: '192.0.2.4', agent: browser + ' mobile' }));
  await writeFile(log + '.1', line({ time: '01/Jan/2026:12:00:10 +0800' }));
  const lookup = ip => ip.endsWith('.4') ? null : { region: '美国 · California', network: 'Example Network' };
  const day = await collectVisits(log, now, lookup);
  assert.equal(day.ips, 3);
  assert.equal(day.initialized, 1);
  assert.equal(day.multiPage, 1);
  assert.equal(day.crossIp, 1);
  assert.equal(day.locations.length, 2);
  assert.deepEqual(day.locations[0], { region: '美国 · California', network: 'Example Network', ips: 2, initialized: 1, multiPage: 1 });
  const { text } = formatReport(day);
  assert.match(text, /美国 · California.*Example Network.*2 个 IP/);
  assert.match(text, /DB-IP/);
  assert.match(text, /归属未知/);
  assert.doesNotMatch(JSON.stringify({ day, text }), /192\.0|Mozilla|private|api\/auth/);
});

test('refreshes, duplicate API calls, late and cross-origin sessions do not inflate the signals', async t => {
  const log = await fixture(t);
  await writeFile(log, line() + session('01', '/') + session('02', '/news') +
    line({ time: '01/Jan/2026:12:00:10 +0800' }) + session('12', '/home') +
    line({ time: '01/Jan/2026:13:00:00 +0800' }) + session('00', '/about', { time: '01/Jan/2026:13:00:01 +0800' }) +
    line({ ip: '192.0.2.2', agent: browser + ' B' }) +
    session('04', '/', { ip: '192.0.2.2', agent: browser + ' B', ref: 'https://research.arvivatherap.com/' }) +
    session('00', '/', { ip: '192.0.2.2', agent: browser + ' B', time: '01/Jan/2026:12:01:01 +0800' }));
  const day = await collectVisits(log, now);
  assert.equal(day.initialized, 1);
  assert.equal(day.multiPage, 0);
  assert.equal(day.crossIp, 0);
});

test('one IP on two browsers is counted once and a lookup error never exposes an address', async t => {
  const log = await fixture(t);
  const alt = { agent: browser + ' alternate' };
  await writeFile(log, line() + session('01') + line(alt) + session('03', '/news', alt));
  const day = await collectVisits(log, now, ip => { throw new Error(ip); });
  assert.equal(day.ips, 1);
  assert.equal(day.initialized, 1);
  assert.equal(day.multiPage, 0);
  assert.match(formatReport(day).text, /归属未知/);
  assert.doesNotMatch(JSON.stringify(day), /192\.0/);
});

test('missing, unparseable or corrupt logs cannot produce a misleading zero report', async t => {
  const log = await fixture(t);
  await assert.rejects(collectVisits(log, now));
  await writeFile(log, 'unknown log format\n' + line({ time: '02/Jan/2026:01:00:00 +0800' }) + line({ time: '31/Dec/2025:09:15:00 +0800' }));
  await assert.rejects(collectVisits(log, now), /日志/);
  await writeFile(log, line());
  await writeFile(log + '.1.gz', 'broken gzip');
  await assert.rejects(collectVisits(log, now), { code: 'Z_DATA_ERROR' });
});

const options = {
  config: { mailMode: 'smtp', smtp: { from: 'sender@example.test' } },
  recipient: 'owner@example.test',
};
const sample = { date: '2026-01-01', ips: 2, loads: 3, initialized: 1, multiPage: 0, crossIp: 1, locations: [] };

test('default CLI prints a preview without mail settings, a state file or any network use', async t => {
  const log = await fixture(t);
  const date = new Date(Date.now() - 86_400_000);
  const [, day, month, year, time] = date.toUTCString().split(' ');
  await writeFile(log, line({ time: `${day}/${month}/${year}:${time} +0000` }));
  const args = ['scripts/visitor-report.mjs'];
  const settings = { env: { VISITOR_REPORT_LOG: log, STATE_DIRECTORY: path.dirname(log) } };
  const run = promisify(execFile);
  const { stdout } = await run(process.execPath, args, settings);
  assert.match(stdout, /1 个独立 IP/);
  assert.doesNotMatch(stdout, /近 7|位访客/);
  await assert.rejects(run(process.execPath, [...args, '--sendd'], settings), /--send/);
  assert.deepEqual(await readdir(path.dirname(log)), ['access.log']);
});

test('send requires SMTP and exactly one explicitly configured recipient', async t => {
  const stateDir = await fixture(t);
  const transport = { sendMail: () => assert.fail('unexpected outbound mail') };
  for (const recipient of [undefined, '', 'x', 'a@example.org,b@example.org', 'a@example.org\r\nBcc: x@example.org']) {
    await assert.rejects(sendReport(sample, { ...options, stateDir, recipient, transport }), /VISITOR_REPORT_TO/);
  }
  await assert.rejects(sendReport(sample, { ...options, stateDir, transport, config: { mailMode: 'development' } }), /MAIL_MODE/);
});

test('only one concurrent sender delivers the report and a second run skips the same date', async t => {
  const stateDir = await fixture(t);
  const messages = [];
  const transport = { async sendMail(message) {
    messages.push(message);
    return { accepted: [message.to.address] };
  } };
  const send = () => sendReport(sample, { ...options, stateDir, transport });
  const results = await Promise.allSettled([send(), send()]);
  assert.ok(results.some(result => result.value === 'sent'));
  assert.equal(await send(), 'skipped');
  assert.deepEqual(messages, [{ ...formatReport(sample), from: options.config.smtp.from, to: { address: options.recipient } }]);
  assert.equal(await readFile(path.join(stateDir, '2026-01-01'), 'utf8'), 'sent');
});

test('a definite SMTP rejection allows retry, uncertain delivery prevents blind resends', async t => {
  const stateDir = await fixture(t);
  const send = sendMail => sendReport(sample, { ...options, stateDir, transport: { sendMail } });
  await assert.rejects(send(async () => ({ accepted: [] })), /SMTP/);
  assert.deepEqual(await readdir(stateDir), []);
  await assert.rejects(send(async () => { throw new Error('timeout with private data'); }), /状态未确认/);
  await assert.rejects(send(() => assert.fail('must not resend')), /状态未确认/);
  assert.equal(await readFile(path.join(stateDir, '2026-01-01'), 'utf8'), 'pending');
});
