import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizeEmail } from '../server/auth-service.mjs';
import { loadConfig } from '../server/config.mjs';
import { createSmtpTransport } from '../server/mailer.mjs';
import { collectVisits, formatReport } from '../server/visitor-stats.mjs';
import { loadGeolocation } from '../server/visitor-geo.mjs';

const uncertain = '投递状态未确认，请核对发件记录后再处理 pending 标记。';

export async function sendReport(day, { config, recipient, stateDir, transport }) {
  if (config.mailMode !== 'smtp') throw new Error('日报发送需要 MAIL_MODE=smtp。');
  let address;
  try { address = normalizeEmail(recipient); }
  catch { throw new Error('VISITOR_REPORT_TO 必须是一个有效的收件邮箱。'); }

  const message = { ...formatReport(day), from: config.smtp.from, to: { address } };
  const mailer = transport ?? createSmtpTransport(config);
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const marker = path.join(stateDir, day.date);
  try {
    // Claim the date before contacting SMTP, including across concurrent processes.
    await writeFile(marker, 'pending', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (await readFile(marker, 'utf8') === 'sent') return 'skipped';
    throw new Error(uncertain);
  }

  let result;
  try {
    result = await mailer.sendMail(message);
  } catch (error) {
    // A timeout after DATA can mean the server accepted the mail but the reply was lost.
    if (!(error.responseCode >= 400) && !['EAUTH', 'ECONNECTION', 'EDNS'].includes(error.code)) {
      throw new Error(uncertain);
    }
  }
  if (!result?.accepted?.length) {
    await unlink(marker);
    throw new Error('SMTP 未接受日报，请检查邮件配置后重试。');
  }
  await writeFile(marker, 'sent');
  return 'sent';
}

async function main(args) {
  if (args.length && (args.length !== 1 || args[0] !== '--send')) {
    throw new Error('用法 npm run visitors [-- --send]，默认仅预览。');
  }
  const lookup = await loadGeolocation(process.env.VISITOR_REPORT_GEO_DIR || undefined);
  const day = await collectVisits(process.env.VISITOR_REPORT_LOG || '/var/log/nginx/access.log', new Date(), lookup);
  if (args.length === 0) {
    console.log(formatReport(day).text);
    return;
  }
  const status = await sendReport(day, {
    config: loadConfig(), recipient: process.env.VISITOR_REPORT_TO,
    stateDir: process.env.STATE_DIRECTORY || '/var/lib/arviva-visitor-report',
  });
  console.log(day.date, status === 'sent' ? 'SMTP 已接受官网日报。' : '该日已发送，跳过。');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error('官网日报执行失败', error.message);
    process.exitCode = 1;
  });
}
