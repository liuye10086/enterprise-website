# Arviva Therapeutics 官网

根据原官网布局重建的独立网站，页面、图片、视频均从本项目加载。官网使用 Node.js 与 PostgreSQL，支持邮箱验证码与阿里云中国大陆手机号验证码登录。2026-11-01 已迁至正式主域名 [arvivatherap.com/home](https://arvivatherap.com/home)，`www` 跳转到主域名，`new.arvivatherap.com` 的解析、站点和证书续期配置已移除。Research 域名现由 PaperAssist 提供服务。官网默认显示英文，选择中文后，同一浏览器会在打开新页面时沿用选择。

旧栏目和新闻链接在主域名跳转到对应新地址，例如 `/sy` → `/home`，并保留查询参数。2026-11-01 的迁移、验收和备份情况见[域名迁移记录](docs/domain-migration-20261101.md)。

官网后续修改从最新的 `origin/main` 开始。2026-11-30 统一基线时，线上应用版本为 `afd82a4`，已包含主域名迁移、Research 直达 PaperAssist 和旧占位页清理。服务器工作树 `/srv/arviva` 跟踪 `origin/main`。

## Git 仓库

仓库：[liuye10086/enterprise-website](https://github.com/liuye10086/enterprise-website)，默认分支 `main`。

```bash
git clone https://github.com/liuye10086/enterprise-website.git
cd enterprise-website
npm ci
npm run build
```

仓库包含源码、测试、数据库迁移与网站所需素材。`.env`、授权码、数据库数据、临时文件、云账号备份记录、内部验收截图和未使用的原始视频仅保留本机，不进入仓库。新电脑或服务器需要参考 `.env.example` 单独配置数据库与邮件服务；`git pull` 只更新代码，不会同步密码或数据库记录。

## 本地运行

需要 Node.js 22 或以上版本、npm 和 PostgreSQL。本机已为项目创建专用数据库角色及 `arviva_website_dev`、`arviva_website_test` 两个独立数据库；连接配置保存在私密的 `.env`，不要覆盖、提交或公开该文件。新环境按照 [PostgreSQL 部署说明](docs/postgresql-deployment.md) 配置。

```powershell
npm ci
npm run db:migrate
npm run build
npm start
```

打开 [真实登录版](http://127.0.0.1:4174/home)。`npm start` 读取 `.env` 并连接 PostgreSQL；修改 `src/` 后重新执行 `npm run build` 并刷新页面，修改后端或配置后重启服务。

可选的 `MAIL_MODE=development` 使用随机六位验证码：点击 **Send code** 后，验证码保存在 `tmp/dev-mail/<规范化邮箱的 SHA-256>.json`，文件中的 `email` 可用于确认收件地址。**这是本地测试投递，没有发送真实邮件**，不能使用固定演示码代替。该模式只允许本机开发，生产环境禁用；`MAIL_MODE=disabled` 不发送验证码。

**邮箱配置（2026-10-19）：** 官网验证码发件人配置为阿里云企业邮箱 `BD@arvivatherap.com`，使用 `MAIL_MODE=smtp`、`SMTP_HOST=smtp.qiye.aliyun.com`、`SMTP_PORT=465`（SSL/TLS），`SMTP_USER` 和 `SMTP_FROM` 均为 `BD@arvivatherap.com`。`SMTP_PASSWORD` 使用该邮箱生成的三方客户端安全密码，只保存在本机或服务器的私密配置中，不进入 Git、聊天或日志；本机先填入被 Git 忽略的 `.env.smtp-update`，验证后再合并到 `.env`。服务地址参考 [阿里邮箱官方客户端配置](https://help.aliyun.com/zh/document_detail/36576.html)。

本地已通过阿里邮箱 TLS 与 SMTP 认证，并将六项邮件配置合并到私密 `.env`，206 项测试通过；本次未发送邮件，真实收信待验证。发布按本地验证、commit/push、服务器拉取同一提交、单独更新邮件私密配置并验证重启的顺序执行，线上切换结果以实际部署验收为准。完整步骤和失败恢复见 [部署说明](docs/postgresql-deployment.md)。仓库只同步代码与配置模板，不会把本机密码同步到服务器。

历史验证记录（QQ 邮箱）：2026-10-10 已验证本机 QQ SMTP TLS 连接、认证及网站验证码接口发送，用户随后确认收信并成功登录；该记录不代表阿里邮箱已通过验证。

配置的邮箱只负责发信，不是唯一允许登录的账号。收件人来自访客在登录框输入的邮箱，其他 QQ 邮箱及其他格式有效的邮箱都可以申请验证码；实际投递结果仍取决于发信服务和收件方。

本机与香港服务器均使用 `SMS_MODE=aliyun-pnvs` 发送真实短信，用户于 2026-10-10 分别确认收信并登录成功；两套环境的每日发送尝试上限各为 10，共用网站专用 RAM 凭据与短信套餐。真实短信配置见 [短信登录说明](docs/sms-login.md)。

需要离线开发时，可手动切换为 `SMS_MODE=development` 并重启：登录框切换 **Phone / SMS**，输入中国大陆 11 位手机号，点击 **Send code**，再到 `tmp/dev-sms/` 中找到对应 `phone` 的 JSON 文件，将其中的 `code` 填回页面。此模式生成随机验证码，10 分钟有效，**不发送真实短信**。文件名为标准 `+86` 手机号的 SHA-256；生产环境和非本机访问都禁止使用此模式，未配置时默认为 `disabled`。

本次使用现有的阿里云企业邮箱 SMTP。邮件配置不绑定服务商，切换只涉及 `MAIL_MODE` 和 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASSWORD`、`SMTP_FROM`；数据库、已注册账号与前端登录流程无需修改。

旧版静态演示单独保留：

```powershell
npm run dev
```

打开 [静态演示版](http://127.0.0.1:4173/home)。此服务监视 `src/` 并自动构建，刷新即可查看改动；它使用演示状态，不连接真实账号数据。两个地址均仅供本机使用，停止终端进程即停止服务。

```powershell
npm test
npm run test:auth
```

认证集成测试使用 `.env` 中的 `TEST_DATABASE_URL`；必须指向专用测试库，不能指向生产库。`npm test` 同时包含页面、素材和原有演示回归。

## 官网访客日报

官网服务器每天北京时间 09:00 发送昨天的官网访问情况。邮件列出主站独立 IP、页面初始化和多页浏览记录，并通过离线库汇总 IP 大致归属地与网络服务商。脚本默认只预览，定时任务独立于官网服务运行。统计口径、私密收件配置和维护步骤见[官网访客日报](docs/visitor-report.md)。

## 登录与产品访问

官网产品入口对所有访客开放。邮箱账号登录后可以查看和修改本人的个人资料。首页和联系页表单生成邮件草稿，由访客自行发送至 `BD@arvivatherap.com`。登录或保存资料不会自动发送联络邮件。

顶部 **Log in** 支持邮箱或中国大陆手机号与六位验证码登录，首次验证成功自动注册，无需密码。验证码 10 分钟有效、最多尝试 5 次，同一目标发送间隔至少 60 秒；会话最长 7 天，退出会撤销服务端会话。数据库保存验证码和会话令牌的摘要，不保存其明文。

进入 `/intelligent` 时，页面自动弹出六页中英文项目介绍。点击「选择项目」、右上角关闭按钮或按 Esc 后，即可免登录选择两个项目。点击「查看项目介绍」可重看。浏览器后退返回时不会再次弹出。关闭 JavaScript 时仍可直接使用项目链接。

官网构建复用[离线介绍](docs/research-introduction.html)的六页正文和七张配图，图注及署名可通过弹窗顶部的「图片来源」按钮查看。独立离线文件仍可直接打开。更新原件后需重新运行 `npm run build`。

点击 **Research Platform** 会直接打开 [PaperAssist](https://research.arvivatherap.com/)，可在新平台登录。本地预览也使用这一地址。旧 Research 占位页、试用入口和工作台的页面地址会跳转至新平台。旧试用查询及领取接口已下线，官网保留历史数据。

**Prediction Platform** 直接打开 [Prediction 预览站](https://thesis.arvivatherap.com/)，本机预览打开 `/prediction-demo.html`。Prediction 子域名使用构建产物 `dist/prediction-demo.html` 作为站点首页。

官网不再提供套餐或支付页面。旧地址 `/plans` 和 `/plans?product=module-01` 跳转到 PaperAssist 首页，`/plans?product=module-02` 跳转到 Prediction 首页。无法识别的项目返回官网项目选择页。跳转不会携带查询参数。

阿里云已于 2026-10-16 添加 `research` 和 `thesis` 两条 A 记录，指向 `47.82.97.195`（TTL 600 秒），两个子域名均已启用 HTTPS。产品站使用新增的独立 Nginx 配置 `arviva-products`；原有 Nginx 文件及链接、`.env` 和 `.env.test` 的发布前后校验结果一致。证书、备份、验证与回滚记录见 [部署说明](docs/postgresql-deployment.md)。未来迁往新服务器时再更换对应记录。

### 静态演示流程

仅在 `npm run dev` 的本机静态入口启用，并显示 Preview / Demo：

1. 点击顶部 **Log in**，输入格式有效的邮箱，点击 **Send code**，使用页面显示的 `123456` 演示登录，不会发邮件或创建真实账号。
2. 无论是否登录，点击 Prediction 均打开本机演示页，点击 Research 均打开 PaperAssist。
3. 顶部 **Demo account** 可退出。演示登录不会消耗历史试用或创建支付记录。

演示使用同一个示例账号，`sessionStorage` 的 `arviva-access-preview-v1` 只保存演示登录标记与产品资格，不保存邮箱、验证码或令牌。它与 PostgreSQL 账号、试用额度完全独立，不作为生产鉴权。

## 文件位置

- `src/render.mjs`：栏目、导航、首页布局与联系信息。
- `src/routes.mjs`：栏目与新闻的固定英文地址、导航标签、旧地址跳转映射。
- `src/styles.css`：电脑与手机样式。
- `src/brand-theme.css`：全站 AI 生物医药主题；首页保留原有布局，轮播默认每 5 秒切换，手动切换后重新计时，后台页面或系统要求减少动态效果时暂停。
- `src/main.js`、`src/runtime-config.js`：页面交互与 live/demo 入口切换；真实服务器提供 live 配置。
- `src/access-live.js`：邮箱和手机号登录、会话更新与退出。
- `src/access.js`、`src/access-state.js`：静态登录演示及 `PRODUCTS` 产品名称、跳转目标配置。
- `src/access-view.mjs`：产品卡片和登录窗口模板。
- `src/prediction-demo.html` 用于 Prediction 本地预览。
- `server/`：配置、邮件及短信投递、认证服务与 HTTP 路由。
- `db/migrations/`、`scripts/migrate.mjs`：PostgreSQL 迁移。
- `src/content.mjs`：读取备份文章并生成内容。
- `src/article-layout.json`：按原站 DOM 核实的文章图文位置；修改备份正文或图片时需同步核实映射，内容不匹配会报错。
- `backup/2026-10-10/`：分类素材与原文；含账号信息的备份校验记录仅留本机。
- `tests/`：页面、素材、交互、构建、服务与真实 PostgreSQL 认证检查。

`dist/` 是生成文件，修改页面请改 `src/`。构建通过清单管理旧产物，未登记文件不会自动删除。真实登录部署需要 Node.js、PostgreSQL、服务器配置和应用代码，**不能只上传 `dist/`**；详见 [部署说明](docs/postgresql-deployment.md)。

## 页面与素材范围

保留 7 个栏目和 5 篇新闻。栏目使用 `/home`、`/about`、`/intelligent`、`/drug-design`、`/investors`、`/news`、`/contact`，根路径 `/` 仍可打开首页。五篇新闻使用 `/news/<英文主题>`，固定地址和原文章 ID 的对应关系保存在 `src/routes.mjs`，原备份文件名、标题、正文和图片顺序保持不变。

本应用收到旧栏目 `/sy`、`/gywm`、`/kyfw`、`/ythpt`、`/tzzzq`、`/xwzx`、`/lxwm` 或五个旧 `/newsinfo/<ID>.html` 地址时，对 GET/HEAD 请求返回 308 跳转到对应新地址，并原样保留查询参数。栏目尾斜杠、`/index.html` 别名及新文章地址的相同别名也跳转到标准地址，不生成重复的旧内容页。新增文章需先在 `src/routes.mjs` 登记固定英文地址。跳转只作用于运行本应用的站点，不会更改原建站平台或域名配置。

`/intelligent` 为 **Super Intelligent Medicine**，两个入口使用 **Research Platform** 和 **Prediction Platform**，产品 ID 不变。两个入口和旧地址 `/research-platform`、`/prediction-platform` 均无需官网登录。`/drug-design` 为 **Innovative Drug Design**，包含研发平台、总部与生产介绍。用户弃用的两张 About Us 背景未使用。

首页使用原来的 3 个本地 SD 视频。用户下载的 `AD 英.mp4` 已在本机归档为 `backup/2026-10-10/videos/ad-en-original.mp4`，不进入 Git 仓库且未加入首页；其编码为 HEVC、实际容器为 QuickTime/MOV，以后用于网页播放时应转换成兼容格式。

首页先显示视频封面，播放时再加载视频。构建时，`scripts/build.mjs` 给图片、视频、样式和脚本的地址加上按文件内容生成的 `?v=` 标记。部署时将 `dist/.asset-versions.json` 和整个 `dist` 一起切换。标记与清单一致的资源可缓存一年，文件更新后地址随之变化。公开页面在浏览器中复用 60 秒，过期后通过 ETag 检查更新。个人资料页每次重新验证，账号接口和运行配置不缓存。

导航、语言切换和项目介绍独立于账号状态检查。每次打开页面仍请求 `/runtime-config.js` 和 `/api/session`，供登录和访客日报使用。浏览器从历史缓存恢复页面时会重新查询账号状态。

企业介绍、首页、平台介绍和合作文案集中维护在 `src/site-copy.mjs`，以 AI 赋能生物医药研发为主线。平台介绍描述研发方向，实际产品功能尚未开放。历史官网备份和五篇新闻正文保持原样；登录和访问状态提示由认证模块管理。

导航通过 `EN / ZH` 切换英文和简体中文。首次访问默认英文，选择保存在当前站点的 `localStorage` 中，键名为 `arviva.language`。`src/initial-language.mjs` 在构建时将当前页所需的译文嵌入 HTML，浏览器在显示正文前应用已选语言。`src/i18n.js` 负责动态提示、页内切换、同站标签页和浏览器后退时的语言同步。新增英文文案需同步补充 `src/locale-*-zh.mjs` 中的对应词条。

语言切换保留 URL、表单值、账号和权限状态。图片内文字和视频音轨保留原素材。禁用 JavaScript 时显示英文。导航中的手机号显示为 `138****8000`，短信登录仍使用中国大陆 +86 号码格式。

联系表单仍会打开访客的邮件应用并生成草稿，需访客确认发送；验证码邮件服务不替代联系表单。目前没有服务端联系表单收件、后台管理或原平台表单服务。

历史首次部署记录（2026-10-10）：网站部署到阿里云香港服务器，使用独立的 `new.arvivatherap.com` 子域名和 HTTPS，当时仅新增 `new` 的 A 记录。服务器使用独立的 PostgreSQL 应用库与测试库，本机账号数据未导入；当时服务器 71 项测试通过，用户确认新版验证码收信及登录成功。后续版本和测试结果以上方当前说明及 [部署记录](docs/postgresql-deployment.md) 为准。当时原官网及企业邮箱记录保持原样。
