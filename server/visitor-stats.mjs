import { createReadStream } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { isIP } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { SECTIONS, ARTICLE_ROUTES } from '../src/routes.mjs';

const DAY = 86_400_000;
const beijingDate = ms => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10);
const combined = /^(\S+) - \S+ \[(\d{2})\/([A-Z][a-z]{2})\/(\d{4}):(\d{2}:\d{2}:\d{2}) ([+-]\d{4})\] "([^"]*)" (\d{3}) \d+ "([^"]*)" "([^"]*)"$/;
const automation = /bot|spider|crawl|headless|preview|monitor|lighthouse|pagespeed|facebookexternalhit|slurp|phantomjs|puppeteer|selenium|playwright|scanner|bingpreview|yandex|python-requests/i;

const site = 'https://arvivatherap.com';
const pages = new Set([...SECTIONS, ...ARTICLE_ROUTES].map(item => item.path).concat('/profile', '/plans'));

function record(line, day) {
  const fields = combined.exec(line);
  if (!fields) return;
  const [, ip, dd, mon, yyyy, time, zone, request, status, referrer, agent] = fields;
  const ms = Date.parse([dd, mon, yyyy, time, zone].join(' '));
  if (!Number.isFinite(ms) || beijingDate(ms) !== day.date) return;
  day.hasLog = true;

  // Nginx combined logs are shared with other hosts. Require a main-site referrer.
  const match = /^GET \/(runtime-config\.js|api\/session) HTTP\/[\d.]+$/.exec(request);
  if (!match || status !== '200' || !referrer.startsWith(site + '/') || !isIP(ip) ||
      !/^Mozilla\//i.test(agent) || automation.test(agent)) return;
  let page = null;
  if (match[1] === 'api/session') {
    page = referrer.slice(site.length).split('?')[0].replace(/\/index\.html$/, '').replace(/\/$/, '') || '/home';
    if (!pages.has(page)) return;
  }
  if (!day.agents.has(agent)) day.agents.set(agent, []);
  day.agents.get(agent).push({ ip, ms, page });
}

function measure(events, addresses) {
  // Look forward to the first session request after each script load. Two
  // session calls during a single page initialization must count only once.
  events.sort((a, b) => b.ms - a.ms || Number(!!b.page) - Number(!!a.page));
  const nextSession = new Map();
  const nextLoad = new Map();
  let nearest;
  for (const event of events) {
    const { ip, ms, page } = event;
    if (page) {
      nextSession.set(ip, event);
      nearest = event;
      continue;
    }
    if (!addresses.has(ip)) addresses.set(ip, { loads: 0 });
    const entry = addresses.get(ip);
    entry.loads++;
    const session = nextSession.get(ip);
    if (session && session.ms - ms <= 60_000) {
      entry.initialized = true;
      const next = nextLoad.get(ip);
      if (next && next.ms - ms <= 30 * 60_000 && next.page !== session.page) entry.multiPage = true;
      nextLoad.set(ip, { ms, page: session.page });
      nextSession.delete(ip);
    } else if (nearest && nearest.ip !== ip && nearest.ms - ms <= 10_000) {
      // Timing and a shared UA are only a clue. Never identify two IPs as the same person.
      entry.crossIp = true;
    }
  }
}

function summarize(date, addresses, lookup) {
  const result = { date, ips: addresses.size, loads: 0, initialized: 0, multiPage: 0, crossIp: 0, locations: [] };
  const groups = new Map();
  for (const [ip, entry] of addresses) {
    result.loads += entry.loads;
    if (entry.initialized) result.initialized++;
    else if (entry.crossIp) result.crossIp++;
    if (entry.multiPage) result.multiPage++;
    if (!lookup) continue;
    let geo;
    try { geo = lookup(ip); } catch { /* Never log a visitor address on a failed lookup. */ }
    const region = geo?.region || '归属未知';
    const network = geo?.network || '网络未知';
    const key = region + '\0' + network;
    if (!groups.has(key)) groups.set(key, { region, network, ips: 0, initialized: 0, multiPage: 0 });
    const group = groups.get(key);
    group.ips++;
    if (entry.initialized) group.initialized++;
    if (entry.multiPage) group.multiPage++;
  }
  result.locations = [...groups.values()].sort((a, b) => b.ips - a.ips || a.region.localeCompare(b.region, 'zh-CN'));
  return result;
}

export async function collectVisits(log, now = new Date(), lookup) {
  const day = { date: beijingDate(now.getTime() - DAY), agents: new Map(), hasLog: false };
  const dir = path.dirname(log);
  const name = path.basename(log);
  // A daily rotation near midnight can split yesterday over two archives.
  const archives = (await readdir(dir)).filter(file =>
    file.startsWith(name + '.') && /^[12](?:\.gz)?$/.test(file.slice(name.length + 1)));
  for (const file of [name, ...archives]) {
    const input = createReadStream(path.join(dir, file));
    await pipeline(input, ...(file.endsWith('.gz') ? [createGunzip()] : []), async stream => {
      for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) record(line, day);
    });
  }
  if (!day.hasLog) throw new Error('昨天没有可解析的访问日志。');
  const addresses = new Map();
  for (const events of day.agents.values()) measure(events, addresses);
  return summarize(day.date, addresses, lookup);
}

export function formatReport(day) {
  const { date, ips, loads, initialized, multiPage, crossIp, locations } = day;
  const lines = [
    `Arviva 官网 · ${date}（北京时间）`,
    '',
    ips ? `主站脚本加载 ${loads} 次，来自 ${ips} 个独立 IP。` : '未观察到符合条件的主站脚本请求。',
    `其中 ${initialized} 个 IP 完成页面初始化，${multiPage} 个 IP 有多页浏览记录。`,
  ];
  if (crossIp) lines.push(`另有 ${crossIp} 个 IP 加载脚本后，10 秒内出现了浏览器标识相同、IP 不同的会话请求。可能涉及代理或自动化，未计入同 IP 初始化。`);
  if (ips > initialized + crossIp) lines.push(`其余 ${ips - initialized - crossIp} 个 IP 未匹配到初始化请求。`);
  if (locations.length) {
    lines.push('', 'IP 大致归属及网络服务商');
    for (const group of locations.slice(0, 20)) {
      const detail = group.initialized ? `，其中初始化 ${group.initialized} 个，多页浏览 ${group.multiPage} 个` : '';
      lines.push(`• ${group.region} · ${group.network}　${group.ips} 个 IP${detail}`);
    }
    if (locations.length > 20) lines.push(`其他地区或网络合计 ${locations.slice(20).reduce((n, row) => n + row.ips, 0)} 个 IP`);
    lines.push('归属地反映网络出口，代理、云主机或移动网络可能造成偏差。');
  } else if (ips) lines.push('', 'IP 归属离线库不可用，今天仅展示访问统计。');
  lines.push('', '如何理解这些数字',
    '已过滤常见爬虫。IP 数不能当作真人数，自动程序也能运行网页脚本。',
    '初始化要求同一 IP 和浏览器标识在加载脚本后 60 秒内成功请求会话接口。',
    '多页浏览要求同一 IP 和浏览器标识在 30 分钟内初始化两个不同页面，刷新不算。');
  if (locations.length) lines.push('', 'IP 归属及网络数据由 DB-IP 提供（CC BY 4.0，已汇总）', 'https://db-ip.com/  https://creativecommons.org/licenses/by/4.0/');
  return {
    subject: `Arviva 官网日报 | ${date} · 初始化 ${initialized} 个 IP，多页浏览 ${multiPage} 个`,
    text: lines.join('\n'),
  };
}
