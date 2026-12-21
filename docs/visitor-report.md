# 官网访客日报

官网服务器通过 `arviva-visitor-report.timer` 每天北京时间 09:00 发送前一个自然日的数据。邮件列出独立 IP、初始化与多页浏览记录，并按地区和网络服务商汇总。时间、收件人及发送状态独立于官网应用。

2026-12-16 11:12 发出了旧版测试邮件，随后用户确认收到。当天改用单日报告，已在服务器上用真实日志预览，没有重复发送。首次自动触发计划为 2026-12-17 09:00。

## 如何解读

- **独立 IP**。Nginx 的多个站点共用 combined 格式日志。只统计浏览器成功 GET `/runtime-config.js` 且来源以 `https://arvivatherap.com/` 开头的请求，过滤常见爬虫与自动化标识。主站通过 `/main.js` 加载这个禁止缓存的模块。每次请求计一次脚本加载，当天同一 IP 使用多个浏览器也只计一个 IP。
- **初始化**。同一 IP 和浏览器标识加载脚本之后，60 秒内成功 GET `/api/session`，来源页面必须属于主站栏目、新闻、个人页或套餐页。未登录也能产生此请求。它表示观察到了脚本执行的迹象，无法证明有人在阅读。
- **多页浏览**。同一 IP 和浏览器标识在 30 分钟内先后初始化不同页面。首页别名、查询参数、刷新和同一次加载中的多个会话请求都不会单独构成多页浏览。
- **跨 IP 线索**。未匹配到同 IP 初始化的脚本来源中，单列 10 秒内出现相同浏览器标识但不同 IP 会话请求的数量。它可能来自代理、自动化程序或恰好使用相同浏览器的不同用户，不据此关联身份。
- 这些时间窗口是估计规则。共享网络、换 IP、禁用脚本、隐藏来源和未识别的机器人都会影响统计。没有多页记录也可能有人只读了一页。主站域名、模块、来源策略、会话接口或日志格式变更时请重新核对。
- 脚本只读 `/var/log/nginx/access.log` 以及每日轮转的 `.1`、`.2`（含 gzip），只处理北京时间昨天。昨天完全没有可解析记录、当前文件不可读或归档损坏时任务报错，日志只覆盖部分时段时仍可能低估。日报不新增 Cookie，不写入业务数据库，不在邮件中展示 IP、浏览器标识、访问路径或经纬度。

## 本地 IP 归属库

使用 [DB-IP City Lite](https://db-ip.com/db/download/ip-to-city-lite) 和 [DB-IP ASN Lite](https://db-ip.com/db/download/ip-to-asn-lite) 的 MMDB 数据，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名。原始 IP 只在服务器本地查询。地区反映网络出口，服务商来自 IP 所属自治系统。按 IP 数量降序展示前 20 个地区与服务商组合，剩余合并，查不到的标注未知。数据库缺失或无法打开时保留行为统计，并在有 IP 时提示归属库不可用。

线上使用 2026 年 12 月版，文件在 `/opt/arviva-visitor-report/geo/` 下，默认文件名为 `city.mmdb` 和 `asn.mmdb`。设置 `VISITOR_REPORT_GEO_DIR` 可指定其他目录。数据库及私密配置不入库。数据源每月发布，当前需手动更新。发信时不联网查询归属或下载数据库。更新时下载官网两份 MMDB 压缩包，解压后对照各自公布的 SHA1 校验未压缩文件。在独立目录预览通过后再一起切换，保留上个可用版本。邮件保留数据来源和许可链接。

## 预览与检查

在有 combined 格式日志的开发环境可设置 `VISITOR_REPORT_LOG` 指向 `access.log`，运行 `npm run visitors`。默认只预览。运行 `node --test tests/visitor-report.test.mjs` 可使用合成数据验证，测试不调用真实发信服务。

线上使用下列命令查看汇总、任务状态和执行记录，不触发发信。

```bash
cd /tmp
sudo runuser -u arviva -g arviva -G adm -- /usr/local/bin/node /opt/arviva-visitor-report/scripts/visitor-report.mjs
systemctl list-timers --all arviva-visitor-report.timer
sudo journalctl -u arviva-visitor-report.service -n 20 --no-pager
```

## 配置与维护

- 代码独立安装在 `/opt/arviva-visitor-report`，使用 Node.js 22 以上版本。`node_modules/mmdb-lib` 按 `package-lock.json` 的版本和完整性摘要单独安装，`node_modules/nodemailer` 软链接复用官网相同依赖。更新官网 Git 工作树不会自动同步日报代码。
- 服务使用官网私密 `/srv/arviva/.env` 的 SMTP 配置。单个收件地址作为 `VISITOR_REPORT_TO` 放在 `/etc/arviva-visitor-report.env`（root 所有、权限 0600）。使用 `sudoedit /etc/arviva-visitor-report.env` 修改，下次运行生效。不要将私密配置提交到仓库。
- `deploy/visitor-report/` 中的两个单元文件安装在 `/etc/systemd/system/`。任务以 `arviva` 用户运行，仅该任务添加 `adm` 附加组。其挂载环境中的 `/var/log` 只展示只读的 Nginx 日志目录。官网进程的权限保持不变。
- `Persistent=true` 允许停机后补触发一次。脚本按实际运行时的昨天生成日报，不逐日补发。明确失败时每 5 分钟重试，每小时最多启动 3 次。暂停使用 `sudo systemctl disable --now arviva-visitor-report.timer`，恢复使用 `sudo systemctl enable --now arviva-visitor-report.timer`。
- 只有带 `--send` 的命令才会发信。手动执行 `sudo systemctl start arviva-visitor-report.service` 会尝试真实投递。脚本按报告日期在 `/var/lib/arviva-visitor-report/` 独占创建状态文件。`sent` 表示 SMTP 已接受，收件箱投递需要另行确认。`pending` 表示进行中或投递状态不明，后续运行不会重复发送。只有在确认没有投递且进程已结束后，才可移走对应日期的 pending 文件并重试。

### 更新独立部署

在干净的临时目录中准备以下文件并保持相对路径。先备份当前独立目录和单元文件，暂停定时器并确认服务空闲。勿覆盖私密配置或发送记录。

```text
package.json
package-lock.json
scripts/visitor-report.mjs
server/visitor-stats.mjs
server/visitor-geo.mjs
server/auth-service.mjs
server/config.mjs
server/mailer.mjs
src/access-state.js
src/routes.mjs
tests/visitor-report.test.mjs
tests/auth-config.test.mjs
deploy/visitor-report/arviva-visitor-report.service
deploy/visitor-report/arviva-visitor-report.timer
```

将代码和测试安装到独立目录，属主和属组为 `root:arviva`，目录权限 0750、文件权限 0640。保留离线库并核对两项依赖。单元文件使用 `root:root`、0644。替换后执行以下检查并核对上面的只读预览，成功后再启用定时器。检查失败时恢复备份，重新加载单元并复验，无需重启官网。

```bash
sudo -u arviva sh -c 'cd /opt/arviva-visitor-report && /usr/local/bin/node --test tests/visitor-report.test.mjs tests/auth-config.test.mjs'
sudo systemd-analyze verify /etc/systemd/system/arviva-visitor-report.service /etc/systemd/system/arviva-visitor-report.timer
sudo systemctl daemon-reload
```
