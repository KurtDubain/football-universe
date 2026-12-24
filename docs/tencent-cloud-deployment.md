# 腾讯云部署与维护

2026-12-25 01:04（北京时间）已更新**个人版**，应用版本 **4.99.6**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚；只更新 `football.dyp02.vip`，云存档柜子的服务端脚本与存档数据未动。
本次从干净的 `main/f78a678` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `f78a678ee67567ff4d416f675417e7d668588a0d`）；`main` 在构建前已推送（`00e84d7..f78a678`），发布来源就是 `main` 的 HEAD，没有特性分支，也没有合并提交。
这一版只放宽存档历史裁剪的五个上限：交手记录 3 → 20 个赛季、转会记录 20 → 40 个赛季、球员奖项 50 → 100 个赛季、球队赛季战绩每队 40 → 80 条、球员赛季数据 25 → 60 个赛季（`src/engine/season/storage-limits.ts`）；赛季奖项、球员页与奖项页三处说明文案改为读常量。经典战役 30 场、退役档案约 300 人、新闻 200 条与 `LONG_SAVE_TARGET_BYTES` 4 MiB 都没动，`SAVE_SCHEMA_VERSION` 仍是 26，落盘格式没变，没有改引擎数值，也没有新增随机数抽数。同一提交里另修了长赛季审计脚本的期望值口径（`scripts/audit-long-save.ts` 新增 `parseExpectedWorld()`，按读档路径补跑 `repairLeagueHonors` + `backfillCoachRecords`），只改脚本，不进发布包。
**门禁**：同一提交上的 `typecheck`、`eslint src scripts`（0 问题）、`docs:check`（v4.99.6，94,430 行 / 344 文件 / 229 测试文件）、`changelog:check`（v4.99.6，6 条）、`scripts:check`、`audio:check` 在推送前已跑过；发布包本身另跑 `BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）与 `BUILD_TARGET=personal editions:check`（personal 144 文件 / 351 模块，`passed: true`）。单测 229 文件 / 2,131 项在 `--maxWorkers=3` 下全绿（78.97 秒，这一轮已包含 `src/edition/parity.test.ts`）；该文件另单独复跑一次 68.89 秒通过（用例自带 180 秒硬超时，没有改）。
体积预算实测（发布包）：entryJs 195,529 / 210,000（gzip 61,746 / 66,000）、initialJs 521,200 / 523,000（gzip 177,034 / 180,000，26 个初始分包）、CSS 203,973 / 204,000（gzip 31,371 / 31,744，2 个文件）、图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000（最大单张 `welcome-annual-v2-DpzscGXk.webp` 150,946 / 163,840）、PWA 预缓存 96 条 / 2,136,072 字节（上限 96 条 / 2,150,000）。本轮没有抬高任何上限；审计版没有重建，体积只测了发布包。
**长赛季审计**（官方 `audit:long-save`，修好期望值口径后在最终产物上复跑）：`passed: true`、exit 0；加载 S1 62 / S50 286 / S100 393 / S150 362 ms，压缩后 845,164 / 3,195,140 / 3,785,608 / 3,782,890 字节，清理 3,782,890 → 3,302,658，rollover 0/0，`capFailures` 为空，`browserErrors` 0。放宽前后的实测（种子 20260716，仓库口径＝字符×2）：压缩后 S20 1.874 → 2.011 MiB、S60 2.207 → 3.490 MiB、S150 2.264 → 3.608 MiB，原始 JSON S150 20.54 → 38.02 MiB，后台压缩 S150 3,422 → 7,147 ms；S150 仍低于 4 MiB 目标，没有触发降 `PLAYER_STATS_HISTORY_SEASONS` 的备选。
**发布前的浏览器验证**（`pnpm verify:release`，个人版生产包，本地预览 4186，真实 Chromium，1280×720 与 390×844，输出 `output/playwright/release-v4996/`）：exit 0，`passed: true`、`failures: []`。深档用种子 20261221 推进 627 回合到第 13 赛季，杯赛加时场 `LC-S13-R32-M9` 上屏为「加时 1-0」、常规时间 0-0，档案里 104 条加时记录全部带常规时间比分；赛历胜负着色与预期一致，教练性格标签面板正常；28 条路由 × 2 视口巡检零控制台错误、无横向溢出；设置页存档构成面板显示的裁剪规则已是新上限（交手 20 季 / 转会 40 季 / 奖项 100 季 / 球队战绩 80 条 / 球员赛季数据 60 季）。备注：编年史页本次没有抽到加时标注（取决于难忘比赛抽样），不算失败。
发布包 9,584,704 字节，SHA-256 `0921b23105221c43a91a964ded769fd4490a6013a61b6842cebcf86441564a4e`，上传后本地与服务器各复算一次一致；包内 144 个文件（147 个 tar 成员、0 个 AppleDouble），用 `COPYFILE_DISABLE=1 tar -czf … -C dist/personal .` 打包，逐文件清单留在 `output/gates/release-v4996/manifest.sha256`（gitignored）；服务器 release 目录同为 144 个文件，逐文件 sha256 与本地零差异（`output/gates/release-v4996/server-manifest.sha256`），release 目录里的 `._` 文件为 0。切换前只读预检：包内 129 个 assets 中 97 个与共享池同名同摘要、32 个新增、0 个同名不同摘要；`nginx -t` 通过；Nginx 未重启（master PID 17060，启动时间仍是 2023-08-26 22:10:03）；4 个容器仍 healthy；磁盘可用 21 GB、可用内存约 986 MB。
切换后 `current` 指向 `v4.99.6-f78a678-20261225`，`previous` 保留 `v4.99.5-52ff856-20261224` 供回滚；`releases` 34 → 35，共享资产池 1,739 → 1,771 个文件。发布前资源记录：`/www/backups/football-deploy/20261225-010458-659265-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.99.6-f78a678-20261225/`（`personal.tar.gz`）。
线上核验：把包内 144 个文件逐个从 `https://football.dyp02.vip` 拉回并复算 sha256，143 个 200 且与本地逐字节一致；唯一的 404 是 `.vite/manifest.json`（vhost「点开头路径返回 404」的既有规则）。`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.99.6 且 buildId 为 `personal:personal-v1:personal:f78a678ee67567ff4d416f675417e7d668588a0d`；`/`、`/index.html`、`/sw.js`、`/manifest.webmanifest`、`/version.json`、`/settings`、`/players`、`/cup/league_cup`（深链接刷新）均 200，入口 `assets/index-T91e5Umu.js` 200（195,529 字节，`immutable`）、主样式 `assets/index-rJGiDSLl.css` 200（196,024 字节，`immutable`），缺失的哈希资源 404（不会回落到 SPA 外壳），HTTP→HTTPS 301，`index.html` 为 `max-age=0, must-revalidate`、`/sw.js` 与 `/version.json` 为 `no-cache, no-store, must-revalidate`，线上 `sw.js` 与本地逐字节一致、预缓存 96 条且含新入口，上一版入口 `assets/index-BxcFQyfL.js` 仍 200（旧页面不受影响）。另用真实 Chromium 只读打开线上欢迎页（两视口）：`ISSUE 4.99.6`、ICP 页脚与备案链接在、无横向溢出、零控制台错误与警告、零请求失败，localStorage 为空（没有点「开始观察」，没有写任何存档）。报告与截图在 `output/gates/release-v4996/live-check.json` 与 `live-{desktop,mobile}-welcome.png`。
**CI**：推送触发的 run `51629466506` 里 Lint、Type check、Changelog consistency、Current documentation、Tournament music assets、Script portability、Test、Audit production dependencies、Build and check production budgets 通过；`Install Chromium for edition verification` 失败（Playwright 1.60.0 不支持 ubuntu26.04，与前几次同因的既有问题），其后的 editions / PWA 校验被跳过。这一轮 CI 不是全绿：被跳过的那一步跑的是 `verify:editions` 与 `verify:pwa-update`，本轮没有跑过；静态的 `budgets:check` 与 `editions:check` 在 CI 的构建步骤里已通过，发布包上另跑了 `BUILD_TARGET=personal` 的这两项与上面的 `verify:release` 浏览器验收。
**未做 / 已知**：没有在生产域名上开局试玩——线上 143 个文件与本地验证过的包逐字节一致，线上那一次只是只读欢迎页；深档与路由验收是在本地预览的发布包上跑的。已打开的 PWA 可能仍持有 4.99.5 的旧页面，需在游戏内检查更新。本轮没有重建审计版，也没有单独跑 `verify:icp-filing`（ICP 页脚由发布包验收与线上只读核验覆盖）。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel，没有重启或删除任何容器，没有动云存档数据。同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`，`/version.json` 仍读 4.61.11、`/healthz` 仍返回 `football-contest-ok`。发布与核验阶段没有做任何 Git 提交或推送；本条台账在核验完成后单独提交并推送。

2026-12-24 22:36（北京时间）已更新**个人版**，应用版本 **4.99.5**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚；只更新 `football.dyp02.vip`，云存档柜子的服务端脚本与存档数据未动。
本次从干净的 `main/52ff856` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `52ff8564d0fd428c163e3b9424b25fa3d1256bf2`）；`main` 在构建前已推送（`61a1b23..52ff856`），发布来源就是 `main` 的 HEAD，没有特性分支，也没有合并提交。线上是从 4.99.3 直接跳到 4.99.5：v4.99.4 此前只提交推送、从未部署。
这一版带两轮改动。v4.99.4：推进在启动那一刻就抓了世界快照，期间点转会决策、上帝之手、赛季预测、观察判断、解雇教练、关闭转会窗或清理战报，会被在途任务按旧快照算出的结果整份盖回去；现在推进期间所有写世界的入口都拿不到世界（操作变空操作，按钮置灰并给提示），推进期间重置或开新局会让这次推进作废，导入存档与云存档下载在推进期间直接拒绝并提示。v4.99.5：每次写盘、重置、导入都在存档旁边记一个归属戳（哪个标签页、第几次写），磁盘上的戳不是自己上次读到或写到的那一个就停止写入并弹横幅（重新载入 / 导出本页存档），压缩还在途中时撞上冲突同样不落地，重置与导入算显式接管；球队编辑器有未保存草稿、云存档面板正在传输时，自动更新不再 500 毫秒后强制刷新；存储写满后写入失败只报一次、10 秒起自动重试（逐次拉长到 60 秒），提示里多了「立即导出」（导出的是这一页内存里的最新存档）。`SAVE_SCHEMA_VERSION` 仍是 26，落盘格式没变，只多了一个几十字节的归属戳键；两轮都没有改动引擎数值，也没有新增随机数抽数。
**门禁**：同一提交上的 `typecheck`、`eslint src scripts`（0 问题）、`docs:check`（v4.99.5，94,411 行 / 344 文件 / 229 测试文件）、`changelog:check`（v4.99.5，7 条，`CHANGELOG_BASE=52ff856`）、`scripts:check`、`audio:check` 在推送前已跑过；发布包本身另跑 `BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）与 `BUILD_TARGET=personal editions:check`（personal 144 文件 / 351 模块，`passed: true`），审计版构建另跑 `BUILD_TARGET=audit budgets:check`（`violations: []`）。CI 的构建步骤里 `budgets:check` 与三个版本的 `editions:check` 也都通过（见下面 CI 一段）；从未在 CI 里跑过的是浏览器校验那一步。
单测 229 文件 / 2,131 项：默认并发下有 14 条纯超时（12×5 秒、1×10 秒、1×180 秒），没有断言失败；`--maxWorkers=3` 后 228 个文件通过，只剩 `src/edition/parity.test.ts`（用例自带 180 秒硬超时），临时把它的超时放到 900 秒实测约 279 秒通过，跑完 `git checkout --` 还原（文件 sha256 一致）；它的依赖图（引擎与版本预设）不在本轮改动范围内。首轮失败的 8 个文件里 7 个单独复跑通过。
体积预算实测（发布包）：entryJs 195,529 / 210,000（gzip 61,745 / 66,000）、initialJs 521,197 / 523,000（gzip 177,036 / 180,000，26 个初始分包）、CSS 203,973 / 204,000（gzip 31,371 / 31,744，2 个文件）、图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000（最大单张 `welcome-annual-v2-DpzscGXk.webp` 150,946 / 163,840）、PWA 预缓存 96 条 / 2,136,065 字节（上限 96 条 / 2,150,000）。审计版读数：入口 195,653 / 61,838、首屏 521,435 / 177,118、CSS 203,973 / 31,371、预缓存 96 条 / 2,136,638。首屏上限本轮从原始 520,000 / gzip 178,000 上调到 523,000 / 180,000（归属戳、写入重试与更新拦截登记都落在首屏图里，审计版实测超出原上限 1,435 字节），逐字节实测与理由写在 `src/config/performance-budgets.ts`；样式表没有新增规则（两条横幅复用已有工具类），实测 203,973 字节，距 204,000 只剩 27 字节。
**发布前的浏览器验证**（个人版生产包，本地预览，真实 Chromium，1280×720 与 390×844，脚本 `output/gates/save-ownership/acceptance.ts`）：exit 0，`failures: []`、`errors: 0`、`warnings: 0`。S1 双标签页：A 落盘后 B 出冲突横幅、B 导出内存存档、磁盘不变、B 重新载入后能写、A 反过来冲突；S2：A 重载后 B 重置，磁盘清空后 A 立刻冲突且写入不复活旧世界；S3：配额写满出横幅、能导出内存存档、空间释放后自动重试成功；S4：无草稿照常刷新、草稿未保存时不刷新、存成模板后刷新。压缩在途时冲突被绕过那条守卫做过变异校验（临时去掉守卫即失败、磁盘被写回过期世界，还原后重新变绿）。这一轮是在用真实提交号重编的发布包上重跑的，推送前那轮记录留在 `output/gates/release-v4995/acceptance-prepush/`；脚本、报告与四张截图在 `output/gates/save-ownership/` 与 `output/gates/release-v4995/`（gitignored），未入库。
切换后 `current` 指向 `v4.99.5-52ff856-20261224`，`previous` 保留 `v4.99.3-eea5b31-20261224` 供回滚；`releases` 共 34 个，共享资产池 1,711 → 1,739 个文件（101 个同名同摘要、28 个新增、0 个同名不同摘要，切换前做过只读预检）。
发布包 9,582,646 字节，SHA-256 `2fb7a6ba9193fa937cbe4c05c13322c512ce740c3f74bb9cbf2a56c11996fa16`，上传后本地与服务器各复算一次一致；包内 144 个文件（147 个 tar 成员、0 个 AppleDouble），用 `COPYFILE_DISABLE=1 tar -czf … -C dist/personal .` 打包，逐文件清单留在 `output/gates/release-v4995/manifest.sha256`（gitignored）；服务器 release 目录同为 144 个文件，逐文件 sha256 与本地零差异（`output/gates/release-v4995/server-manifest.sha256`），release 目录里的 `._` 文件为 0。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.99.5 且 buildId 为 `personal:personal-v1:personal:52ff8564d0fd428c163e3b9424b25fa3d1256bf2`；`/`、`/index.html`、`/sw.js`、`/manifest.webmanifest`、`/version.json`、`/settings`（深链接刷新）均 200，入口 `assets/index-BxcFQyfL.js` 200（195,529 字节，`immutable`）、主样式 `assets/index-rJGiDSLl.css` 200，`.vite/manifest.json` 404（vhost 第 33 行「点开头路径返回 404」的既有规则），缺失的哈希资源 404（不会回落到 SPA 外壳），HTTP→HTTPS 301，`/sw.js` 与 `/version.json` 为 `no-cache, no-store, must-revalidate`、`index.html` 为 `max-age=0, must-revalidate`，`sw.js` 预缓存 96 条且含新入口，上两版入口 `assets/index-BWlOK4lL.js` 与 `assets/index-CwoRdnRT.js` 仍 200（旧页面不受影响）。另用真实 Chromium 只读打开线上欢迎页（两视口）：`ISSUE 4.99.5`、ICP 页脚在、无横向溢出、零控制台错误与警告、零请求失败；没有点「开始观察」，没有写任何存档。报告与截图在 `output/gates/release-v4995/live-check.json` 与 `shots/`。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master PID 17060，启动时间仍是 2023-08-26 22:10:03）；4 个容器仍 healthy；磁盘可用 21 GB、可用内存约 0.98 GB。发布前资源记录：`/www/backups/football-deploy/20261224-223645-781253-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.99.5-52ff856-20261224/`。
**CI**：推送触发的 run `51604862633` 里 Lint、Type check、Changelog consistency、Current documentation、Tournament music assets、Script portability、Test、Audit production dependencies、Build and check production budgets 通过；`Install Chromium for edition verification` 失败（Playwright 1.60.0 不支持 ubuntu26.04，与 4.99.4 那次同因的既有问题），其后的 editions / PWA 校验被跳过。这一轮 CI 不是全绿：被跳过的那一步跑的是 `verify:editions` 与 `verify:pwa-update`（个人版与参赛版本地预览上的浏览器校验），本轮没有跑过；静态的 `budgets:check` 与 `editions:check` 在 CI 的构建步骤里已通过，发布包上另跑了 `BUILD_TARGET=personal` 的这两项与上面的四场景浏览器验收。
**未做 / 已知**：没有在生产域名上开局试玩——线上 144 个文件与本地验证过的包逐文件哈希一致，线上那一次只是只读欢迎页；四个场景的浏览器验收是在本地预览的发布包上跑的。已打开的 PWA 可能仍持有 4.99.0 / 4.99.3 的旧页面，需在游戏内检查更新。已知边界：两个标签页在同一瞬间写盘（毫秒级窗口）仍可能都通过比对，后写的赢；冲突之后那一页只能重新载入或导出，在这页开新局同样写不进去；桌面端冲突横幅会压住右下角的浮动推进按钮，修它要新增约 50 字节 CSS 而样式表只剩 27 字节余量，本轮没有擅自抬高上限。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel，没有重启或删除任何容器，没有动云存档数据。同机其他站未受影响：参赛版 `/version.json` 仍读 4.61.11、`/healthz` 仍返回 `football-contest-ok`。本条台账只做了本地提交，没有推送。

2026-12-24 00:36（北京时间）已更新**个人版**，应用版本 **4.99.3**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚；只更新 `football.dyp02.vip`，云存档柜子的服务端脚本与存档数据未动。
本次从干净的 `main/eea5b31` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `eea5b311eda1198b796e9f707d0493c726e25304`）；`main` 在构建前已推送（`0204bec..eea5b31`），发布来源就是 `main` 的 HEAD，没有特性分支，也没有合并提交。线上是从 4.99.0 直接跳到 4.99.3：v4.99.1 与 v4.99.2 此前只提交推送、从未部署。
这一版带三件事。v4.99.1：存档读不出来时不再删除活动键，原文原样留在本机并挡住后续写入，欢迎页给出恢复入口（下载这份存档 / 删除它重新开始，开始按钮被禁用），错误边界也改走同一个丢弃函数。v4.99.2：转会窗未处理决策的计数与自动结算新闻共用一个函数；推进入口（外壳 4 处、仪表盘 2 处）、转会市场「全自动剩余」、仪表盘「交由球队处理」、导入存档（先确认，再自动下载一份当前存档作备份，800 毫秒后覆盖并刷新）、球队编辑器自定义开局、云存档下载写入本机，全部先弹确认。v4.99.3：首屏 gzip 上限按 CI 的 zlib 口径从 177,000 上调到 178,000（原始字节上限 520,000 不动）。`SAVE_SCHEMA_VERSION` 仍是 26，落盘格式没变。
**门禁**：同一提交上的 `typecheck`、`eslint src scripts`（0 问题）、`docs:check`（v4.99.3，94,005 行 / 344 文件 / 229 测试文件）、`changelog:check`（v4.99.3，3 条，`CHANGELOG_BASE=0204bec`）、`scripts:check`、`audio:check`、`test`（229 文件 / 2,118 用例）在推送前已跑过；发布包本身另跑 `BUILD_TARGET=personal budgets:check`（`passed: true`）与 `BUILD_TARGET=personal editions:check`（personal 144 文件 / 351 模块，`passed: true`）。`editions:check` 在 CI 里从未跑过（Chromium 安装步骤失败后被跳过），这一轮是本地跑的。
体积预算实测（发布包）：entryJs 195,527 / 210,000（gzip 61,750 / 66,000）、initialJs 519,315 / 520,000（gzip 176,286 / 178,000，26 个初始分包）、CSS 203,973 / 204,000（gzip 31,371 / 31,744）、图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000（最大单张 `welcome-annual-v2-DpzscGXk.webp` 150,946 / 163,840）、PWA 预缓存 96 条 / 2,131,910 字节（上限 96 条 / 2,150,000）。生产配置（ICP 开启 + `football.dyp02.vip`）的 initialJs 原始字节只剩 685 字节余量；CI 那种默认配置的构建是原始 518,955、gzip 177,166。
**发布前的浏览器验证**（个人版生产包，本地预览，真实 Chromium，1280×720 与 390×844）：全新存档两视口的欢迎页版本号 4.99.3、ICP 页脚在、无横向溢出、零控制台错误与警告，开局后刷新仍回到仪表盘。坏存档恢复：启动后与空闲 1.5 秒后原文都没被改写，欢迎页恢复入口可见、开始按钮被禁用，下载到的文件与写入的坏原文逐字节一致，删除后活动键清空、面板消失、能正常开新局，手机视口同样有入口。不可逆确认：导入存档与「用自定义球队开局」各恰好弹一个确认，取消时没有下载、没有刷新、世界不变。包内静态核对到转会自动结算的确认文案。临时脚本与报告留在 `output/gates/release-v4993/`（gitignored），未入库。
切换后 `current` 指向 `v4.99.3-eea5b31-20261224`，`previous` 保留 `v4.99.0-eee1672-20261223` 供回滚；`releases` 共 33 个，共享资产池 1,711 个文件。
发布包 9,579,060 字节，SHA-256 `ccd8e9d77ec50a5ccea11adf5b027713417c4538c2e67b148f4cbe95f47620a6`，上传后本地与服务器各复算一次一致；包内 144 个文件（147 个 tar 成员、0 个 AppleDouble），用 `COPYFILE_DISABLE=1 tar -czf … -C dist/personal .` 打包，逐文件清单留在 `output/gates/release-v4993/manifest.sha256`（gitignored）；服务器 release 目录同为 144 个文件，逐文件 sha256 与本地零差异，release 目录与共享池里的 `._` 文件均为 0。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.99.3 且 buildId 为 `personal:personal-v1:personal:eea5b311eda1198b796e9f707d0493c726e25304`；`/`、`/sw.js`、`/manifest.webmanifest`、`/version.json` 均 200，入口 `assets/index-BWlOK4lL.js` 200，`.vite/manifest.json` 404，缺失的哈希资源 404（不会回落到 SPA 外壳），HTTP→HTTPS 301，`/sw.js` 为 `no-store`、哈希资源为 `immutable`，上一版入口 `assets/index-CwoRdnRT.js` 仍 200（旧页面不受影响）。另用真实 Chromium 只读打开线上欢迎页（两视口）：版本号 4.99.3、ICP 页脚在、无横向溢出、零控制台错误与警告；没有点「开始观察」，没有写任何存档。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间仍是 2023-08-26 22:10:03）；磁盘可用 21 GB、可用内存约 1.0 GB。发布前资源记录：`/www/backups/football-deploy/20261224-003634-802615-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.99.3-eea5b31-20261224/`。
**未做 / 已知**：没有在生产域名上开局试玩——线上 144 个文件与本地验证过的包逐文件哈希一致，线上那一次只是只读欢迎页。已打开的 PWA 可能仍持有 4.99.0 的旧页面，需在游戏内检查更新。主页「交由球队处理」与云存档下载写入本机前的确认这两处，本轮仍没有在浏览器里点过（前者要打完一个赛季进回顾页，后者要连云存档服务）。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel，没有重启或删除任何容器，没有动云存档数据。同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（`/version.json` 仍读 4.61.11，`/healthz` 仍返回 `football-contest-ok`）。本地 `dist/personal` 在重建前有 14 个 12-23 00:29 遗留的 `xxx 2.*` 重复文件（线上没有，不属于任何已发布包），重建时随清空目录一并删除，备份在 `output/gates/release-v4993/dist-personal-v4.99.0-backup/`。

2026-12-23 00:43（北京时间）已更新**个人版**，应用版本 **4.99.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚；同轮把云存档柜子的服务端脚本升到支持 gzip 的版本。
本次从干净的 `main/eee1672` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `eee16727d0a4bed214661930a6fd689f2477069f`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`/version.json` 仍读 4.61.11、`/healthz` 仍返回 `football-contest-ok`。
本轮先提交并推送到 `origin/main`（`18223cc..eee1672`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。线上是从 4.95.0 直接跳到 4.99.0（v4.96.0–v4.98.1 此前只提交推送、从未部署）。
这一版只做云存档：设置页面板在上传/下载期间显示阶段（打包 / 上传 / 下载 / 写入本机）、进度条、已传字节与速度，并给一个「取消」；传输改走 gzip —— 上传体在浏览器里压好再发（带 `Content-Encoding: gzip`），下载由服务端按 `Accept-Encoding` 直接发落盘的那份 gzip，`GET /saves` 多一个 `capabilities.gzip` 字段让客户端协商，老服务端没有这个字段时退回明文。`SAVE_SCHEMA_VERSION` 仍是 26，落盘格式没变，云端老存档照常能下载；服务端解压后同样受 64 MiB 约束，其它编码 415、坏 gzip 400。
**门禁是在发布提交上重跑的**：`pnpm install --frozen-lockfile`、`typecheck`（`tsc -b`）、`eslint src scripts`（0 问题）、`test`（229 文件 / 2,112 测试全过）、`docs:check`（v4.99.0）、`changelog:check`（v4.99.0，4 条，`CHANGELOG_BASE=3354542`）、`scripts:check`、`audio:check`、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）、`BUILD_TARGET=personal editions:check`（personal 144 文件 / 351 模块，`passed: true`）。
体积预算实测（发布包）：entryJs 194,319 / 210,000（gzip 61,346 / 66,000）、initialJs 517,461 / 517,500（gzip 175,647 / 176,000，26 个初始分包）、CSS 203,973 / 204,000（gzip 31,371 / 31,744）、图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000（最大单张 `welcome-annual-v2-DpzscGXk.webp` 150,946 / 163,840）、PWA 预缓存 96 条 / 2,129,775 字节（上限 96 条 / 2,150,000）。initialJs 只剩 39 字节余量：紧凑导出函数放在 `src/services/cloud-saves.ts`（延迟分包），放进 `src/store/save-backup.ts` 会进首屏 `game-store` 分包并顶破预算。
切换后 `current` 指向 `v4.99.0-eee1672-20261223`，`previous` 保留 `v4.95.0-066564c-20261221` 供回滚；`releases` 共 32 个。
发布包 9,574,626 字节，SHA-256 `035eef5961ed08e1a69ec5006e14e5ba92aa00077352764d7e0d67478724d887`，上传前后本地与服务器各复算一次一致；包内 144 个文件（147 个 tar 成员、0 个 AppleDouble），用 `COPYFILE_DISABLE=1 tar -czf … -C dist/personal .` 打包，逐文件清单留在 `output/gates/release-v4990/manifest.sha256`（gitignored）。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.99.0 且 buildId 为 `personal:personal-v1:personal:eee16727d0a4bed214661930a6fd689f2477069f`；`/`、`/sw.js`、`/manifest.webmanifest`、`/version.json` 均 200，入口 `assets/index-CwoRdnRT.js` 200，`.vite/manifest.json` 404，HTTP→HTTPS 301。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间仍是 2023-08-26 22:10:03）；磁盘可用 21 GB、可用内存约 1.0 GB。发布前资源记录：`/www/backups/football-deploy/20261223-004215-004309-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.99.0-eee1672-20261223/`。
**云存档柜子（同轮升级）**：先在服务器 Node 16.18.0 + 临时目录、临时端口 3299 上自测新脚本 14 项全过（明文与 gzip 上传、`capabilities`、gzip 下载的响应头与内容、`q=0` 与不带 `Accept-Encoding` 仍发明文、415、400、删除），再把旧脚本（9,279 字节）和目录里那一份真实存档备份到 `/www/backups/football-saves/20261223-004617`，`install -m 600` 换成新脚本（11,874 字节，SHA-256 `2d736dd448f961269927c8c1a57509bddfa155eff5c6456cf7261547cbfe85a4`）后 `systemctl restart football-cloud-saves`；存档数据文件前后 SHA-256 一致（`2707c3f8…`），服务 active、日志只有启动行。换上后经 nginx 核验 15 项全过：无令牌 401、`capabilities.gzip`、gzip 下载响应带 `Content-Encoding: gzip` 与 `Vary: Accept-Encoding` 且线上字节等于落盘字节（1,460,046）、解压后长度与 SHA-256 都等于元数据（25,350,234 字节）、明文下载一致、`Content-Encoding: br` 返回 415、坏 gzip 返回 400、存档目录文件清单前后不变且没有 `.tmp`。核验只有只读下载加两个不写入的负例，没有新增或删除任何存档，也没有打印令牌。
**未做 / 已知**：没有对线上网页包再做一次浏览器试玩——线上 144 个文件与本地验证过的包逐文件哈希一致，本地那次即等价证据；也没有在生产域名上用真实浏览器跑一遍上传下载（那要把令牌填进浏览器并往柜子里写一份存档）。已打开的 PWA 可能仍持有 4.95.0 的旧页面，需在游戏内检查更新。下载进度那一行的字节与速度按解压后计（限速 200 KB/s 的链路上显示 2.78 MB/s），不是链路速度；上传那一行是真实线上字节。服务器 `/tmp/football-saves-stage-20261223/` 留着本次上传的三个脚本副本（无令牌），未删除。同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。

2026-12-21 14:47（北京时间）已更新**个人版**，应用版本 **4.95.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/066564c` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `066564cba56f4988a00d3dfd57025294c4f7993a`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`/version.json` 仍读 4.61.11。
本轮先提交并推送到 `origin/main`（`45fce34..066564c`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。发布提交在推送前 amend 过三次，都只改注释与提交说明的准确性（预算注释里的 gzip 读数口径、Chronicle 裁剪提示的实现描述、浏览器验证发现的德比卡片补修），不改行为。
这一版是数据闭环收口：升降级时间窗（级别改写推迟到赛季结算，续约、赛季末动量与黑马新闻改按本季真实级别查榜）、射手王口径统一为联赛进球、球队页删掉恒为 0 的本季累计财政字段且转会窗改读入账后账本、自由球员入池打市场哨兵并新增自由球员详情视图、教练中心新增「已退役」筛选与三态统计、初始教练确定性合同终点与三条解雇路径都注册 caretaker 档案、杯赛与归档比分统一为「常规时间比分 + 加时/点球标注」（胜负与进球统计仍按含加时最终比分，两回合总比分仍按含加时合计）、对比/历史/转会/编年史补上裁剪窗口说明。`SAVE_SCHEMA_VERSION` 仍是 26，本轮新增的 `regHome`/`regAway`、`regHomeGoals`/`regAwayGoals` 都是可选字段，旧档缺省时回退原显示。
**发布前浏览器验证时发现并补修**：对阵图里德比场次的状态行此前只显示德比名，会把加时/点球标注整个顶掉；本轮把行分改成常规时间比分后，这类场次会出现「1-1 却有胜者、看不到加时」，现在德比名与标注并列显示（`CupBracket.tsx` + `Cup.ui.test.tsx` 断言）。
**门禁是在发布提交上重跑的**：`typecheck`（`tsc -b`）、`eslint src scripts`（0 问题）、`test`（227 文件 / 2,084 测试全过）、`docs:check`（v4.95.0，92,607 行 / 341 文件 / 227 测试文件）、`changelog:check`（v4.95.0，10 条，`CHANGELOG_BASE=45fce34`）、`scripts:check`、`audio:check`（13 轨 / 7.33 MiB）、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）、`BUILD_TARGET=personal editions:check`（personal 143 文件 / 347 模块，`passed: true`）。
体积预算实测（发布包）：entryJs 194,319 / 210,000（gzip 61,343 / 66,000）、initialJs 517,375 / 517,500（gzip 175,598 / 176,000，26 个初始分包）、CSS 203,973 / 204,000（gzip 31,371 / 31,744）、图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000（最大单张 `welcome-annual-v2-DpzscGXk.webp` 150,946 / 163,840）、PWA 预缓存 96 条 / 2,130,016 字节（上限 96 条 / 2,150,000）。initialJs 上限本轮由 517,000 提到 517,500（gzip 上限不变）：caretaker 中性档案在首屏依赖图里、必须同步拿到；为腾字节把只在赛季结算用的合同补齐挪到独立模块 `src/engine/coaches/coach-contract-backfill.ts`（行为不变），并把 `club-honors-*.js` 移出预缓存（只被已延迟的 PlayerDetail / TeamDetail 引用）。gzip 读数会随内嵌提交号浮动 1~2 字节，所以预算注释以原始字节为准。
**发布前的浏览器验证**（个人版生产包，真实 Chromium，1280×720 与 390×844）：全新存档两视口的欢迎页版本号 4.95.0、ICP 页脚在、无横向溢出、零控制台错误与警告，开局后刷新仍回到仪表盘。深档验证用引擎在 Node 里推进到第 6 季后压缩注入应用自己的存档信封：存档被接受（赛季号仍为 6）、联赛杯决赛（常规 1-1、加时 0-1）在对阵图与列表视图都显示常规时间比分与「加时 0-1」标注、刷新后仍在、切换关注球队触发真实写盘后 `regHome` / `regHomeGoals` 仍在；自由球员详情页渲染自由球员视图；教练页「已退役 (7)」筛选在；转会页、历史页荣誉殿堂页签、对比页选中两队后都有裁剪口径说明；27 条路由 × 2 视口巡检零控制台错误、无横向溢出。临时脚本与报告留在 `output/gates/` 与 `output/playwright/personal-v4950/`（gitignored），未入库。
切换后 `current` 指向 `v4.95.0-066564c-20261221`，`previous` 保留 `v4.94.0-df8230a-20261219` 供回滚；`releases` 共 31 个。
发布包 9,565,883 字节，SHA-256 `986efb23a6dd35cc819eb2290b8f4cafda9536dfcee159104e59c9775acff1b9`，上传前后本地与服务器各复算一次一致；包内 143 个文件，服务器 release 目录同为 143 个文件，逐文件 sha256 与本地 `dist/personal` 零差异。本轮用 `COPYFILE_DISABLE=1 tar -czf … -C dist/personal .` 打包，包内与共享资产池的 `._` 文件均为 0。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.95.0 且 buildId 为 `personal:personal-v1:personal:066564cba56f4988a00d3dfd57025294c4f7993a`；`/`、`/sw.js`、`/manifest.webmanifest`、`/version.json` 均 200，入口 `assets/index-ZUllZZ9i.js` 200，`.vite/manifest.json` 404，HTTP→HTTPS 301。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间仍是 2023-08-26 22:10:03）；磁盘可用 21 GB。发布前资源记录：`/www/backups/football-deploy/20261221-144714-228391-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.95.0-066564c-20261221/`。
**未做 / 已知**：没有对线上包再做一次浏览器试玩——线上 143 个文件与本地验证过的包逐文件哈希一致，本地那次即等价证据。已打开的 PWA 可能仍持有 4.94.0 的旧页面，需在游戏内检查更新。`Calendar.tsx` 的胜负着色仍按常规时间比分，与比赛详情弹窗（按含加时）存在既有差异，本轮按范围克制未动。闭环探针剩余 4 个失败项都不是产品缺陷（lz-string 探针限制、F0 探针假设、金靴≠射手王属设计、A5 探针断言漏算加时）。编年史页面本次验证没有出现加时标注（取决于难忘比赛抽样），归档行的常规时间比分由落盘校验与单测覆盖。同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（`/version.json` 仍读 4.61.11，`/healthz` 仍返回 `football-contest-ok`）。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。

2026-12-19 13:08（北京时间）已更新**个人版**，应用版本 **4.94.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/df8230a` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `df8230aaff35e8f8e2f017eb554fb18cc5ca191b`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`/version.json` 仍读 4.61.11。
本轮先提交并推送到 `origin/main`（`07fa8f1..df8230a`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。v4.93.0（第 4 轮教练层）此前只提交推送、从未部署，所以线上是从 4.92.0 直接跳到 4.94.0。
这一版只做 D11：球员退役进教练候选池时带上性格标签，上岗后只改三类概率——合同到期续约（忠诚 +10 / 领袖 +5 / 雇佣兵 −12 / 浪子 −8 / 野心家 −5 个百分点，夹在 5%~95%）、夺冠后功成身退（忠诚 −3 / 浪子 +4 / 野心家 +3，基线 8%，夹在 1%~40%）、60~72 岁的退役节奏（少年老成提前两年、大器晚成推后两年，真实年龄仍决定 60 门槛与 72 硬顶）。评分、加成、风格匹配、战术与比赛模型一律不读标签，另外六个标签（铁人、玻璃人、大心脏、火药桶、干净利落、独狼）继承但教练侧无效。标签只是移动既有概率阈值，不新增随机数抽数；`BALANCE.COACH_TAG_EFFECT_WEIGHT` 设为 0 时，3 颗种子 × 39 归档季的探针输出与改动前逐字节一致。`SAVE_SCHEMA_VERSION` 仍是 26，只新增可选字段 `tags`，旧档缺省为空、已上岗的 from-player 教练不追溯补标签。本轮没有改界面。
实测（3 颗种子 × 39 归档季）：在岗 from-player 占 24.9~34.9%（基线 25.3~35.0%），其中 70~76% 至少带一个标签；续约概率平均位移 −0.2~−0.9 个百分点（22~32% 非零），夺冠离任位移在 ±0.4 个百分点以内，退役年龄平均位移 −0.49~+0.01 岁；留任组续约率 50% → 76%、离任组 47% → 36%（留任组 28 → 38 次合同到期）。平衡：联赛场均进球 2.42~2.53（基线 2.45~2.54）、杯赛 2.52~2.63（不变）、每季换帅 10.1~10.5 次（基线 10.3~10.6）、不同冠军数 8~11 支且单队最多 11~14 冠（基线 9 支、11~14 冠）、在岗教练评分均值 64.7~66.0（基线 64.9~66.1）。
**门禁是在发布提交上重跑的**：`typecheck`（`tsc -b`）、`eslint src scripts`（0 问题）、`test`（227 文件 / 2,077 测试全过）、`docs:check`（v4.94.0，92,114 行 / 340 文件 / 227 测试文件）、`changelog:check`（v4.94.0，6 条，`CHANGELOG_BASE=07fa8f1`）、`scripts:check`、`audio:check`（13 轨 / 7.33 MiB）、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）、`BUILD_TARGET=personal editions:check`（personal 142 文件 / 346 模块，`passed: true`）。个人版生产包另做了真实浏览器冒烟（1280×720 与 390×844 两个视口）：欢迎页版本号 4.94.0、ICP 页脚在、教练页加成卡片点按展开、球队页偏科标签与教练页契合度都在、零控制台错误、无横向溢出。
体积预算实测（发布包）：entryJs 194,319 / 210,000（gzip 61,344 / 66,000）、initialJs 516,957 / 517,000（gzip 175,398 / 176,000，26 个初始分包）、CSS 203,973 / 204,000（gzip 31,371 / 31,744）、图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000（最大单张 `welcome-annual-v2-DpzscGXk.webp` 150,946 / 163,840）、PWA 预缓存 96 条 / 2,131,726 字节（上限 96 条 / 2,150,000）。三张标签位移表放在 `src/engine/coaches/coach-tags.ts` 而不是 `BALANCE`：BALANCE 被首屏图携带，预算余量只剩 69 字节，三张表实测 +244 字节会顶破 517,000。
切换后 `current` 指向 `v4.94.0-df8230a-20261219`，`previous` 保留 `v4.92.0-6ab14d3-20261218` 供回滚；`releases` 共 30 个。
发布包 9,567,693 字节，SHA-256 `aa80ccfe74b98367d973ad5cbfc46e39c94178d800629a65887e91476a09e10e`，上传前后本地与服务器各复算一次一致；包内 142 个文件，服务器 release 目录同为 142 个文件，逐文件 sha256 与本地 `dist/personal` 零差异。
**打包瑕疵与处置**：本轮用 `tar -czf … -C dist/personal .` 打包，macOS 的 tar 把文件的 `com.apple.provenance` 扩展属性写成了 AppleDouble 成员（`._*`），而 macOS 的 `tar -tzf` 列表会隐藏它们——本地按列表数出来是 142 个文件，实际包里有 290 个成员。发布脚本把 145 个垃圾文件解进 release 目录，并把 `assets/` 下的 127 个复制进了共享资产池（其余 release 目录与参赛版都没有 `._` 文件）。经确认后删除（release 目录 145 个 + 共享池 127 个，全部是 163 字节的 AppleDouble，不被任何 release 引用）：删除后 release 142 个文件与本地逐文件哈希零差异、共享池 1,531 个文件、残留 `._` 文件 0，线上复核正常。后续打包改用 `COPYFILE_DISABLE=1 tar -czf … -C dist/personal .`，避免再次带入。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.94.0 且 buildId 为 `personal:personal-v1:personal:df8230aaff35e8f8e2f017eb554fb18cc5ca191b`；`/`、`/sw.js`、`/manifest.webmanifest`、`/version.json` 均 200，入口 `assets/index-C1SKkLqv.js` 200，`.vite/manifest.json` 404，HTTP→HTTPS 301。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间仍是 2023-08-26 22:10:03）；磁盘可用 21 GB。发布前资源记录：`/www/backups/football-deploy/20261219-130845-150527-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.94.0-df8230a-20261219/`。
**未做 / 已知**：没有对线上包再做一次浏览器试玩——线上 142 个文件与本地冒烟过的包逐文件哈希一致，本地那次即等价证据。已打开的 PWA 可能仍持有 4.92.0 的旧页面，需在游戏内检查更新。同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（`/version.json` 仍读 4.61.11，`/healthz` 仍返回 `football-contest-ok`）。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。

2026-12-18 19:49（北京时间）已更新**个人版**，应用版本 **4.92.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/6ab14d3` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `6ab14d350eef23e0559b9efe1148be5880c1fb54`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`/version.json` 仍读 4.61.11。
**发布顺序与以往不同**：本轮先本地提交并发布，`origin/main` 尚未推送。本机 Clash 内核（mihomo v1.19.20）存活、控制接口正常，但配置里的 `mixed-port 7897` 没有任何进程监听，系统代理开关也全是关的，直连 github.com 同样不通，推送被环境挡住；发布来源是本地 `main` 的 HEAD `6ab14d3`，推送待代理恢复后补。v4.89.0 的球队名人堂此前也从未部署过，所以线上是从 4.88.0 直接跳到 4.92.0。
这一版把教练层的三轮改动一起带上线。v4.90.0 补上赛季末的三类换帅记录并修正赛季末上任的任期起点；v4.91.0 让赛季初保护期真正生效、把抗压能力接进压力计算、把连败改成加速推高压力；v4.92.0 把士气加成接进士气恢复（双向回归均衡，每点 +0.25 步长），并把新生成教练的联赛 / 杯赛适性对齐种子教练（此前只有传控与防反能拿到 1~2，40 季跑下来 75% 在岗教练联赛适性为 0、87.5% 杯赛适性为 0），同时删掉零引用的 `src/engine/coaches/coach-effects.ts`、给教练页加成卡片接上 title 说明。三轮都改变模拟结果；`SAVE_SCHEMA_VERSION` 仍是 26，未新增或改名任何存档字段，存档里已有教练的数值不变。
**门禁是在发布提交上重跑的**：`typecheck`（`tsc -b`）、`eslint src scripts`（0 问题）、`test`（223 文件 / 2,026 测试全过）、`docs:check`（v4.92.0，91,643 行 / 338 文件 / 223 测试文件）、`changelog:check`（v4.92.0，6 条，`CHANGELOG_BASE=ba3db5c`）、`scripts:check`、`audio:check`（13 轨 / 7.33 MiB）、三版构建 + `budgets:check` + `editions:check`（personal 142 文件 / 344 模块，`passed: true`）。审计版浏览器探针 `verify-club-honors` 通过（零控制台错误）；发布用的个人版生产包另做了真实浏览器冒烟（1280×720 与 390×844 两个视口）：ICP 页脚在、教练页加成卡片带新 title 说明（安切洛蒂 联赛 +9 / 杯赛 +10 / 士气 +9）、零控制台错误、无横向溢出。
体积预算实测（发布包）：entryJs 194,319 / 210,000、initialJs 515,510 / 517,000（gzip 174,836 / 176,000）、CSS 203,973 / 204,000、图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000、PWA 预缓存 96 条 / 2,128,873 字节（上限 96 条 / 2,150,000）。
切换后 `current` 指向 `v4.92.0-6ab14d3-20261218`，`previous` 保留 `v4.88.0-66d571b-20261218` 供回滚；`releases` 共 29 个。
发布包 9,553,876 字节，SHA-256 `05a767a7d752a7bfdc35899737d13dc5530b83878e6577ef893187e1d58599d8`，上传前后本地与服务器各复算一次一致；包内 142 个文件，服务器 release 目录同为 142 个文件，逐文件 sha256 与本地 `dist/personal` 零差异。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.92.0 且 buildId 为 `personal:personal-v1:personal:6ab14d350eef23e0559b9efe1148be5880c1fb54`；`/`、`/sw.js`、`/manifest.webmanifest`、`/version.json` 均 200，`.vite/manifest.json` 404，HTTP→HTTPS 301。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间仍是 2023-08-26 22:10:03）；磁盘可用 21 GB。发布前资源记录：`/www/backups/football-deploy/20261218-194858-460751-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.92.0-6ab14d3-20261218/`。
**未做 / 已知**：没有对线上包再做一次浏览器试玩 —— 线上产物与本地冒烟过的包逐文件哈希一致，本地那次即等价证据。已打开的 PWA 可能仍持有旧页面，需在游戏内检查更新。`origin/main` 仍是 4.89.0（`251841c`），本地领先 4 个提交（`7eda9c9`、`ba3db5c`、`6ab14d3` 与本次台账提交），推送后 main 的 CI 仍会在 Chromium 步骤红。同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（`/version.json` 仍读 4.61.11，`/healthz` 仍返回 `football-contest-ok`，`releases` 仍是 6 个）。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。

2026-12-18 01:40（北京时间）已更新**个人版**，应用版本 **4.88.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/66d571b` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `66d571bf04a7e66a67f44632b512f55028d919d3`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`/version.json` 仍读 4.61.11。
本轮直接提交在 `main` 上（`85975dc`、`19ffd65`、`4179236`、`66d571b`，父提交 `ae8fdf0`），先推送到 `origin/main`（`ae8fdf0..4179236`、`4179236..66d571b`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。
这一版把**赛事音乐用开源采样重做**并接入：8 首新曲入库 `src/assets/audio/`（赛季床三首 `league-season-bed-a` / `league-season-bed-b` / `league-season-night`、世界杯三段 `world-cup-theme-v2` / `world-cup-final-v2` / `world-cup-champion-v2`、典礼两段 `ceremony-opening-v1` / `ceremony-closing-v1`），删除被替换的 11 个旧文件，5 首杯赛身份主题原样保留，目录现 13 个文件 / 7,686,068 字节（7.33 MiB）。`src/feedback/ambient-music.ts` 的场景映射改到新曲，gain 按**有效响度**对齐（曲目 LUFS + 20·log10(gain)）：赛季床 0.47（池三首共用一个场景 gain）、世界杯 0.53 / 0.52 / 0.71、四个典礼 0.61 / 0.63 / 0.64 / 0.64，5 个杯赛 gain 不变；四个典礼共用两段录音，各自仍带自己的 gain。生成管线入库 `scripts/music-v2/`（`pnpm music:generate:v2`；采样不入库，只记 URL 与 sha256），旧生成器 `scripts/generate-tournament-music.ts` 默认全量只写它仍拥有的 5 首杯赛主题。`scripts/check-audio-assets.ts` 改 13 文件清单（单曲 1.2 MB、10–90 秒、总量 8 MB），`scripts/verify-world-cup-experience.ts` 三处资产名断言改 `-v2`。同一版还带上直播时序收尾与无障碍补全、三处数据与文案修正，以及手机端积分榜点行展开、触屏 16 像素、安全区与横向滚动提示。本轮没有动模拟：`SAVE_SCHEMA_VERSION` 仍是 26，未新增或改名任何存档字段，不消耗模拟随机数。
**门禁是在主仓 `main` 上重跑的**：`typecheck`（`tsc -b`）、`lint`（需加忽略项 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'`，0 问题）、`test`（217 文件 / 1,961 测试全过）、`changelog:check`（v4.88.0，12 条，`CHANGELOG_BASE=ae8fdf0`）、`docs:check`（v4.88.0，90,367 行 / 333 文件 / 217 测试文件）、`scripts:check`、`audio:check`（13 轨 / 7.33 MiB）、`BUILD_TARGET=personal editions:check`（`passed: true`，140 文件 / 338 模块）、`BUILD_TARGET=personal budgets:check`（在本次正式构建产物上重跑，`passed: true`，`violations: []`）。
体积预算实测：entryJs 194,319 / 210,000（gzip 61,321 / 66,000）、initialJs 511,913 / 515,000（gzip 173,503 / 176,000，26 个初始分包）、CSS 203,789 / 204,000（gzip 31,345 / 31,744）、图片 app 809,684 / 1,050,000、部署 1,278,877 / 2,400,000（最大单张 `welcome-annual-v2` 150,946 / 163,840）、PWA 预缓存 **94 条 / 2,116,856 字节**（上限 94 条 / 2,150,000，条目数仍到上限）。相对 v4.87.0 的 initialJs 511,478，首屏涨 435 字节（gzip 173,339 → 173,503，+164），余量剩 3,087 字节 / 2,497 gzip。
切换后 `current` 指向 `v4.88.0-66d571b-20261218`，`previous` 保留 `v4.87.0-ea283fc-20261217` 供回滚；`releases` 共 28 个。
发布包 9,541,230 字节，SHA-256 `b23dc6a2774779a4a36b2663eeb52dfdfb29542e2a88788a48514a49892fa240`，上传前后本地与服务器各复算一次一致；包内 140 个文件，服务器 release 目录同为 140 个文件。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.88.0 且 buildId 为 `personal:personal-v1:personal:66d571bf04a7e66a67f44632b512f55028d919d3`；13 个音频资产全部 200（`audio/x-m4a`、`public, max-age=31536000, immutable`）且逐个复算 sha256 与仓库源文件零不一致；线上入口 `index-C55nGcFh.js` 与音频分包 `game-feedback-C0JG8c36.js` 引用全部 8 个新资产、不引用任何被替换的资产；`sw.js` 与本地构建逐字节一致（SHA-256 `8fef85a32f63db522b39fbce4982cd6b17b8f9f4d358372bcef49ca704156d14`）。
**上传前的浏览器验证换过口径**：仓库自带的 `scripts/verify-world-cup-experience.ts` 与 `scripts/verify-tournament-music.ts` 在音乐改动之前的 `19ffd65` 上就以完全相同的错误失败（前者卡在 `buildAuditWorlds()` 的 `S4 tournament began before the domestic season ended` 断言、根本没进浏览器；后者因为 headless 没放开自动播放策略、且杯赛页的音乐会话被 `season_opening` 典礼抢占而拿不到 `started`），所以这两套脚本本次都不作为门禁。改为用临时脚本只验本次真正改动的 8 首新曲：真实浏览器里走到 8 个场景，全部拿到 `started`，播放的资产与预期一致，稳定后音量逐个等于接线 gain（0.61 / 0.47 / 0.63 / 0.64 / 0.53 / 0.52 / 0.64 / 0.71），`loop` 与曲目表一致，赛季床轮换两次后三首全部播到，控制台零错误，通过后才上传。临时脚本与报告留在 `output/gates/`（gitignored），未入库。
**未做 / 已知**：那两套 verify 脚本仍然过期未修（世界杯赛程夹具断言与当前引擎不符；音乐脚本没有典礼 override 处理、也没有放开自动播放策略），留待后续单独处理。本机没有音频回放条件，未做人耳试听，只有客观证据（解码、时长、响度、浏览器内的播放进度与音量）。被替换的 10 个旧音频资产仍可访问——站点用共享的不可变资产池，为回滚保留，新包不请求它们。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间仍是 2023-08-26 22:10:03）；磁盘可用 21 GB。发布前资源记录：`/www/backups/football-deploy/20261218-014029-319057-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.88.0-66d571b-20261218/`。
同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（`/version.json` 仍读 4.61.11，`/healthz` 仍返回 `football-contest-ok`，`releases` 仍是 6 个）。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。

2026-12-17 11:23（北京时间）已更新**个人版**，应用版本 **4.87.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/ea283fc` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `ea283fc1358333fd820724123591c65574aa1588`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`/version.json` 仍读 4.61.11。
本轮直接提交在 `main` 上（`ea283fc`，父提交 `6796136`），先推送到 `origin/main`（`6796136..ea283fc`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。
这一版新增**云存档文件柜**：设置页「云存档」面板可以把当前存档整份上传到服务器、也可以把云端任意一份下载回来覆盖本机，支持多份存档并存。服务端是零依赖的 `server/cloud-saves.mjs`（列表 / 上传 / 下载 / 删除四个接口 + 令牌鉴权，存档原样存取、不解析不改写），前端是 `src/services/cloud-saves.ts` + `src/components/CloudSavePanel.tsx`，只在个人版显示。没有账号、没有自动同步、没有存档分支；令牌只存在浏览器 localStorage，不进构建产物。`SAVE_SCHEMA_VERSION` 保持 26，未新增或改名任何存档字段，不消耗模拟随机数。
**门禁是在主仓 `main` 上重跑的**：`typecheck`（`tsc -b`）、`lint`（需加忽略项 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'`，0 问题）、`test`（215 文件 / 1,944 测试全过）、`changelog:check`（v4.87.0，6 条，`CHANGELOG_BASE=6796136`）、`docs:check`（v4.87.0，89,947 行 / 332 文件 / 215 测试文件）、`scripts:check`、`audio:check`（15 轨 / 4.08 MiB）、`BUILD_TARGET=personal editions:check`（`passed: true`，142 文件 / 339 模块）、`BUILD_TARGET=personal budgets:check`（在本次正式构建产物上重跑，`passed: true`，`violations: []`）。
体积预算实测：entryJs 194,319 / 210,000（gzip 61,318 / 66,000）、initialJs 511,478 / 515,000（gzip 173,339 / 176,000）、CSS 202,822 / 204,000（gzip 31,127 / 31,744）、PWA 预缓存 **94 条 / 2,114,068 字节**（上限 94 条 / 2,150,000，条目数仍到上限）。云存档面板落在本来就不进预缓存的 Settings 分包里，所以首屏与预缓存条目数都没有变化。
切换后 `current` 指向 `v4.87.0-ea283fc-20261217`，`previous` 保留 `v4.86.0-7e08ffb-20261217` 供回滚；`releases` 共 27 个。
发布包 6,174,343 字节，SHA-256 `7c425f64f706c5d6165a7033ee1c4442f6f33f05b23594eb7a9a956cb218d842`，上传前后本地与服务器各复算一次一致；包内 142 个文件。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.87.0 且 buildId 为 `personal:personal-v1:personal:ea283fc1358333fd820724123591c65574aa1588`；`index.html` 引用的 29 个资产全部 200，逐个复算哈希与本地零不一致；Settings 分包哈希与本地一致且含面板标记；`sw.js` 200、缺失资产 404、`.vite/manifest.json` 404、HTTP→HTTPS 301 均正常。
**服务器新增**：`/www/server/football-saves`（0700）、随机生成的令牌文件 `.token`（值未打印、未读）、`cloud-saves.mjs`（SHA-256 `f1911a9f11d87c8d8b1df83ec2100e0885415bcf39508e4b5060bf0c26717e9a`，与仓库一致）、systemd 单元 `football-cloud-saves.service`（`active` + `enabled`，只监听 `127.0.0.1:3210`）。nginx 在 `football-personal.conf` 的 443 `server` 块里加了 `location ^~ /api/` 反代到 `127.0.0.1:3210`（备份 `football-personal.conf.bak-20261217-112234`）；线上 `/api/healthz` 返回 `{"ok":true}`、未授权 `/api/saves` 返回 401。
**事故记录**：第一次改 nginx 时用了 Python 3.6 的 `pathlib.write_text`，默认 ASCII 编码在写入含中文注释的内容时抛错，而 `write_text` 是先截断再写，导致 `football-personal.conf` 被清空；随后 `nginx -t` 仍然通过（空文件是合法配置）并 reload，`football.dyp02.vip` 约 1 分钟回落到默认 server。已用备份原样恢复、`nginx -t` 通过后 reload，站点恢复（`/healthz`、`/version.json`、首页均复核正常），再改用「写临时文件 + `os.replace` + 字节写入」重做这次修改。Nginx 未重启（master 启动时间仍是 2023-08-26 22:10:03）。
**未做**：没有用真实令牌做生产端到端（令牌不读、不打印），只做了错误令牌的线上冒烟——生产包的面板能渲染、同源 `/api` 可达、401 被正确翻译成「令牌无效或已失效」；上传 / 下载 / 删除的完整闭环是在本地开发服务器 + 本地柜子上验证的（种子 20260730 建宇宙 A → 上传 → 重置并用种子 11111 建宇宙 B → 下载 → 本机 `world` 与上传那份逐字段哈希一致 → 删除后云端为空，控制台零错误）。
**已知小缺陷（未修）**：连接时先写配置再校验令牌，所以填错的令牌会被留在浏览器 localStorage 里、面板切到「已连接」视图并显示错误，需要点「断开连接」才清除。
同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`。没有修改 DNS、证书、续签任务、博客或 Vercel；磁盘可用 21 GB。

2026-12-17 03:37（北京时间）已更新**个人版**，应用版本 **4.86.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/7e08ffb` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `7e08ffb62aace94e61bb6214bc1e4eb38f5d3b9f`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。
本轮直接提交在 `main` 上（`7e08ffb`，父提交 `dd1455a`），先推送到 `origin/main`（`dd1455a..7e08ffb`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。
这一版把点球大战两脚之间的事情做完：只要没有点球在踢就不再加载公开比赛续接（连带没有传球声），画面只画主罚与门将——结果与庆祝期用刚踢完那一脚，等待期用下一脚，并把两人摆在下一脚将要摆的位置、球放回点球点；等待期氛围降到 0.45，人群爆发仍留给踢球那一刻（点球期间声床被钉死 0.9，只有 `danger` 跨 0.72 才触发）。新增 `src/components/pitch-canvas/shootout-camera.ts`（`nextShootoutKick` / `shootoutHoldFor`）与 8 项单测；点球间隙镜头改从比赛数据取下一脚，同一镜头换端改硬切，结果与庆祝期留在刚踢完那一端。另有换人牌从名单读两行名字（`beat-label.ts`）、助攻沿用所属进球的高光并显示助攻人、重新开球补哨声、点球是否中柱以 `shootout.outcome` 为准、声床按主客分边（主 1 / 客 0.46 / 中立 0.72）并随主队领先略响、调试快照改按需构建、画面循环不再每帧查询 `prefers-reduced-motion`、看台辉光 12 → 1 个渐变；音乐侧世界杯主题随赛程三段递进（决赛曲改循环）、杯赛页进行中自动起播并在被拦截时于首次手势后重试、联赛床扩到 13 条路由 + 4 个详情前缀。`SAVE_SCHEMA_VERSION` 保持 26，未新增或改名任何存档字段，不消耗模拟随机数。
**门禁是在主仓 `main` 上重跑的**：`typecheck`（`tsc -b`）、`lint`（需加忽略项 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'`，0 问题）、`test`（214 文件 / 1,934 测试全过）、`changelog:check`（v4.86.0，12 条，`CHANGELOG_BASE=dd1455a`）、`docs:check`（v4.86.0，89,567 行 / 330 文件 / 214 测试文件）、`scripts:check`、`audio:check`（15 轨 / 4.08 MiB）、`BUILD_TARGET=personal editions:check`（`passed: true`，142 文件 / 337 模块）、`BUILD_TARGET=personal budgets:check`（在本次正式构建产物上重跑，`passed: true`，`violations: []`）。本轮未跑 `audit:player-performance`：改动只在画面、声音与音乐，不碰模拟与评分。
体积预算实测：entryJs 194,319 / 210,000（gzip 61,315 / 66,000）、initialJs 511,478 / 515,000（gzip 173,333 / 176,000）、CSS 202,751 / 204,000（gzip 31,120 / 31,744）、PWA 预缓存 **94 条 / 2,113,997 字节**（上限 94 条 / 2,150,000，**条目数已到上限**）。相对 v4.85.0 的 initialJs 511,267，首屏涨 211 字节（gzip 173,286 → 173,333，+47），余量剩 3,522 字节 / 2,667 gzip。
切换后 `current` 指向 `v4.86.0-7e08ffb-20261217`，`previous` 保留 `v4.85.0-68d37f3-20261217` 供回滚；`releases` 共 26 个。
发布包 6,171,804 字节，SHA-256 `dcc9d3455618bb34ea28147f09c10c5f09a0f89b0a6ea3b5c1f3daba163a07c1`，上传前后本地与服务器各复算一次一致；服务器 release 目录 142 个文件，与本地包内文件数一致。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.86.0 且 buildId 为 `personal:personal-v1:personal:7e08ffb62aace94e61bb6214bc1e4eb38f5d3b9f`；`index.html` 引用的 27 个资产与 `MatchLive` chunk 共 28 个线上下载全部 200，逐个复算哈希与本地零不一致；HTTP→HTTPS 301、`sw.js` 200、缺失资产 404、`.vite/manifest.json` 404 均正常。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间 2023-08-26 22:10:03，早于本次切换），磁盘可用 21 GB。发布前资源记录：`/www/backups/football-deploy/20261217-033705-408044-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.86.0-7e08ffb-20261217/`。
本轮没有对生产包做浏览器试玩，也没有听音频：点球间隙的实测是在源码开发服务器上做的（30 秒跨 6 个间隙：等待期与结果期画面恒为 2 人、球在点球点 x 0.12 / 0.88 与 y 0.5、机位锁在下一脚的球门、跨脚最大位移 0.0032、控制台零错误），等待期氛围 0.45 与传球声消失只有代码与单测证据。
同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（时间戳 2026-09-25 19:25），`/version.json` 仍读 4.61.11。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。

2026-12-17 01:36（北京时间）已更新**个人版**，应用版本 **4.85.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/68d37f3` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `68d37f31a8a6989337ba49b41c1b9859904bf4f4`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。
本轮直接提交在 `main` 上（`68d37f3`，父提交 `9e4fa6a`），先推送到 `origin/main`（`9e4fa6a..68d37f3`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。
这一版修掉了同一分钟内连续事件会让直播卡死的问题（新增 `scene-start.ts` 统一开场状态机，含 9 项单测），并补上三段此前只有播报没有画面的演出：裁判 `officials.ts`（全程在场，与球最小间距实测 0.06、目标 0.05，停表时站在死球旁）、对抗 `challenge.ts`（22 帧，接应 12 m、被抢断 14 m）、换人与红牌走位 `beat-walk.ts`（200 帧到位 / 300 帧离场，24 帧淡入淡出）；`broadcast-figures.ts` 为此扩出叠加式对抗姿态、`alpha`、号码与 `official` 阵营。另有球网随入网点形变、门柱抖动（进球 22 帧 / 2.4px、中柱 16 帧 / 1.8px）、球速拖影按速度调制、看台对牌 / 换人 / 定位球 / 扑救的短脉冲、reduced motion 收敛、射门锁镜、出脚同步、声床随危险度与进球余韵抬升、犯规停表哨声（同一 `beat.id` 只响一次），以及解说去掉没有模拟依据的战术断言。`SAVE_SCHEMA_VERSION` 保持 26，未新增或改名任何存档字段，不消耗模拟随机数。
**门禁是在主仓 `main` 上重跑的**：`typecheck`（`tsc -b`）、`lint`（需加忽略项 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'`，0 问题）、`test`（212 文件 / 1,896 测试全过）、`changelog:check`（v4.85.0，12 条，`CHANGELOG_BASE=9e4fa6a`）、`docs:check`（v4.85.0，88,755 行 / 328 文件 / 212 测试文件）、`scripts:check`、`audio:check`（15 轨 / 4.08 MiB）、`BUILD_TARGET=personal editions:check`（`passed: true`，326 模块）、`BUILD_TARGET=personal budgets:check`（在本次正式构建产物上重跑，`passed: true`，`violations: []`）。本轮未跑 `audit:player-performance`：改动只在画面、声音与解说，不碰模拟与评分。
体积预算实测：entryJs 194,273 / 210,000（gzip 61,301 / 66,000）、initialJs 511,267 / 515,000（gzip 173,286 / 176,000，26 个块）、CSS 202,751 / 204,000（gzip 31,120 / 31,744）、图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000、PWA 预缓存 93 条 / 2,108,580 字节（上限 94 条 / 2,150,000）。新增代码全部落在懒加载的 `MatchLive` 路由 chunk（172,327 → 185,611 字节），首屏 JS 字节数与 v4.84.0 相同。
切换后 `current` 指向 `v4.85.0-68d37f3-20261217`，`previous` 保留 `v4.84.0-38e54e0-20261216` 供回滚。
发布包 6,167,225 字节，SHA-256 `52f8f272cfce3b3c3a6da2007b918459d94c7ac0afbf40bccdd6996ca5d24641`，上传前后本地与服务器各复算一次一致；服务器 release 目录 141 个文件逐个复算与本地清单零差异（比对时两端都须 `LC_ALL=C sort`）。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.85.0 且 buildId 为 `personal:personal-v1:personal:68d37f31a8a6989337ba49b41c1b9859904bf4f4`；`index.html` 引用的 27 个资产与 `MatchLive` chunk 共 28 个线上下载全部 200，逐个复算哈希与本地零不一致。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（容器内 master 启动时间 2026-10-01 11:24:50、宝塔 master 启动时间 2023-08-26 22:10:03，均早于本次切换），磁盘可用 21 GB。发布前资源记录：`/www/backups/football-deploy/20261217-013654-940391-activate-personal`。
本轮没有对生产包做浏览器试玩，也没有听音频：裁判 / 对抗 / 走位的实测是在源码开发服务器上做的（完整模式打到第 50 分钟，两轮，裁判与球最小间距 0.06、对抗上演 3 次、红牌与换人走位最多 3 个 figure 同时在场），动画只有截图抽查与数值断言，没有逐帧看。
同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（时间戳 2026-09-25 19:25），`/version.json` 仍读 4.61.11、`/healthz` 仍返回 `football-contest-ok`。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。

2026-12-16 20:23（北京时间）已更新**个人版**，应用版本 **4.84.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/38e54e0` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `38e54e08e9bd78a4be7e58964968139e4193132f`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。
本轮直接提交在 `main` 上（`38e54e0`，父提交 `e24df4b`），先推送到 `origin/main`（`e24df4b..38e54e0`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。
这一版把直播画面的战术姿态差从中场纵深 6.9 米 / 后卫宽度 8.1 米放大到 10.5 米 / 12.1 米（3.3 → 5.0 个球员身高），并把早已实现的传中弧线高度与 playOrigin 接入变成屏幕尺度门禁（传中抬升 ≥ 4 个球半径、反击 ≤ 3、战术与边线机位姿态差 ≥ 4 / ≥ 3 个球员身高，禁区机位只断言 ≥ 2 并写明原因），补上「球员不瞬移」与「画质切换单帧尺寸变化 ≤ 2%」两条观感断言；新增 `src/feedback/crowd-reaction.ts`，用纯 TypeScript 合成嘘声 / 叹息 / 鼓掌三种可辨反应并按看台分边，替换掉此前所有非进球事件共用的同一段滤波噪声（电平按进球咆哮校准，三个缓冲区在开场哨预建）；典礼封盘页与环球闭幕页先把冠军牌单独印出并定格 1.8 / 2.2 秒再排其余部分（杯赛印章不加定格，reduced-motion 下牌子尺寸不变只去掉定格），典礼时长上限从 2800 / 3600 毫秒上调到 3000 / 4000 毫秒。`SAVE_SCHEMA_VERSION` 保持 26，未新增或改名任何存档字段，不消耗模拟随机数。
**门禁是在主仓 `main` 上重跑的**：`typecheck`（`tsc -b`）、`lint`（需加忽略项 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'`）、`test`（201 文件 / 1,784 测试）、`changelog:check`（v4.84.0，5 条，`CHANGELOG_BASE=e24df4b`）、`docs:check`（v4.84.0，86,934 行 / 319 文件 / 201 测试文件）、`scripts:check`、`audio:check`（15 轨 / 4.08 MiB）、`BUILD_TARGET=personal editions:check`（`passed: true`，141 文件 / 326 模块）、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）。本轮未跑 `audit:player-performance`：改动只在画面、声音与典礼界面，不碰模拟与评分。
体积预算实测：entryJs 194,273 / 210,000（gzip 61,305 / 66,000）、initialJs 511,267 / 515,000（gzip 173,291 / 176,000，26 个块）、CSS 202,751 / 204,000（gzip 31,120 / 31,744）、PWA 预缓存 93 条 / 2,095,499 字节（上限 94 条 / 2,150,000）。首屏 JS 字节数与 v4.83.0 完全相同——新增代码全部落在懒加载的 `MatchLive` 与典礼 chunk 里。
切换后 `current` 指向 `v4.84.0-38e54e0-20261216`，`previous` 保留 `v4.83.0-9716020-20261216` 供回滚。
发布包 6,163,775 字节，SHA-256 `f615b2e0bb88cebe4eb13883a56db8a8eca6d51674b08a1508f8667380b0b4ae`，上传前后本地与服务器各复算一次一致；服务器 141 个文件逐个复算与本地清单零差异（比对时两端都须 `LC_ALL=C sort`，否则 macOS 的 BSD sort 与 GNU sort 会给出假的 diff）。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.84.0 且 buildId 为 `personal:personal-v1:personal:38e54e08e9bd78a4be7e58964968139e4193132f`；`index.html` 引用的 27 个资产从线上下载复算零不一致且全部 200；`MatchLive-DbhygIG8.js`（172,327 字节）与典礼懒加载 chunk（`CeremonyOverlay-C-qijQkq.js` / `CeremonyOverlay-CUUssuhY.css`）单独取回复算也全部 200 且与本地一致，线上 chunk 内能取到 `boo` / `groan` / `applause` 三种反应键；`releases` 24 个。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间 2026-10-01 11:24:50，早于本次切换），磁盘可用 21 GB。发布前资源记录：`/www/backups/football-deploy/20261216-202358-286597-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.84.0-38e54e0-20261216/`。
本轮没有做生产包浏览器试玩，也没有听音频：三种看台反应只有峰值、RMS、过零率与包络的实测证据（过零率 482 / 556 / 5077 次每秒，尾首段能量比 0.79 / 0.47），加冕定格的节奏只有单元测试与样式表，没有浏览器截图。
同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（时间戳 2026-09-25 19:25:50），`/version.json` 仍读 4.61.11、`/healthz` 仍返回 `football-contest-ok`。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。
2026-12-16 00:28（北京时间）已更新**个人版**，应用版本 **4.83.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/9716020` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号 `97160203b4cdee49ad6fe208cfec018faba8455e`），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。
本轮直接提交在 `main` 上（`9716020`，父提交 `3cda9aa`），先推送到 `origin/main`（`3cda9aa..9716020`）再构建发布，发布来源就是 `main` 的 HEAD；没有特性分支，也没有合并提交。
这一版把赛事与赛季音乐从 9 首扩到 15 首（新增 4 段典礼曲与 2 段联赛床变体，原有 9 首 SHA-256 未变，合计 4,279,701 字节），联赛床改成三首曲池随机轮换，四个典礼页各带专属配乐（经音乐会话 override 借用，直播 hold 或手动暂停时不接管），典礼推导结果全部入队并新增「全部跳过」，冠军牌 / 领奖台 / 个人荣誉 / 参赛名单换上真队徽与奖杯标，PWA 运行时缓存改为匹配全部 `.m4a`（上限 8 → 16）。`SAVE_SCHEMA_VERSION` 保持 26，未新增或改名任何存档字段，不消耗模拟随机数。
**门禁是在主仓 `main` 上重跑的**：`typecheck`（`tsc -b`）、`lint`（需加忽略项 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'`）、`test`（199 文件 / 1,749 测试）、`changelog:check`（v4.83.0，7 条，`CHANGELOG_BASE=3cda9aa`）、`docs:check`（v4.83.0，86,456 行 / 318 文件 / 199 测试文件）、`scripts:check`、`audio:check`（15 轨 / 4.08 MiB）、`BUILD_TARGET=personal editions:check`（`passed: true`，141 文件 / 325 模块）、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）。本轮未跑 `audit:player-performance`：改动只在声音与典礼界面，不碰模拟与评分。
体积预算实测：entryJs 194,273 / 210,000（gzip 61,307 / 66,000）、initialJs 511,267 / 515,000（gzip 173,298 / 176,000，26 个块）、CSS 202,288 / 204,000（gzip 31,046 / 31,744）、PWA 预缓存 93 条 / 2,091,727 字节（上限 94 条 / 2,150,000）。
切换后 `current` 指向 `v4.83.0-9716020-20261216`，`previous` 保留 `v4.82.0-5524d50-20261127` 供回滚。
发布包 6,161,492 字节，SHA-256 `9f256e2c86addde8625b33e8855f8d1aa59f42550cc38e4fc90990508fae65d5`，上传前后本地与服务器各复算一次一致；服务器 141 个文件逐个复算与本地清单零差异（比对时两端都须 `LC_ALL=C sort`，否则 macOS 的 BSD sort 与 GNU sort 会给出假的 diff）。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.83.0 且 buildId 为 `personal:personal-v1:personal:97160203b4cdee49ad6fe208cfec018faba8455e`，`index.html` last-modified 为 2026-12-15 16:28:18 GMT（= 北京时间 12-16 00:28:18，与切换时刻对应）且与本地构建哈希一致（`d2c80d7b…`），HTTP→HTTPS 301、`/settings` 200、`sw.js` 200、缺失资产 404、`.vite/manifest.json` 404 均正常，`index.html` 引用的 27 个资产从线上下载复算零不一致且全部 200；6 首新音频与典礼懒加载 chunk（`CeremonyOverlay-*.js` / `*.css`）单独取回复算也全部 200 且与本地一致；`releases` 23 个。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（master 启动时间仍是 2023-08-26 22:10:03，worker 启动时间 2026-10-01 11:24:50，均早于本次切换），磁盘可用 21 GB。发布前资源记录：`/www/backups/football-deploy/20261216-002819-140653-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.83.0-9716020-20261216/`。
本轮没有做生产包浏览器试玩，也没有听音频：典礼页面与「全部跳过」只在 5198 端口的独立 dev origin 上看过（未碰玩家存档），音频证据只有时长、体积、RMS 与峰值；直播 hold 与手动暂停两个守卫只有单元测试。
同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（时间戳 2026-09-25 19:25），`/version.json` 仍读 4.61.11、`/healthz` 仍返回 `football-contest-ok`。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。
2026-11-27 10:30（北京时间）已更新**个人版**，应用版本 **4.82.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/5524d50` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 为完整提交号），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。
**本轮是快进合并，不是 `--no-ff`**：`main` 原本就是 `feat/tail-calibration` 的祖先，2 个提交（`b20168e` 实现 + `5524d50` 表述修正）零冲突直接快进，历史保持线性，没有产生合并提交。源码先合并并推送到 `origin/main`（`4e5e7d3..5524d50`）再构建发布，发布来源就是 `main` 的 HEAD。特性分支 `feat/tail-calibration` 本轮未推送到远端。
这一版把赛季评分校准表从单段线性改成两段：P95 以下完全沿用原表（中位、scale、`POSITION_VALUE_OFFSET` 一个数没改，十二个组的位置表现 p50 与 p95 逐位不变，膝点连续），P95 以上接第二段，解到让顶级联赛每组在自己的 P99.9 落到同一个绝对值 112（= 赛季分 100）。低级别尾斜率继承顶级联赛，不截断时三级别后卫尾斜率会解到 10.26 对顶级 4.71。评分版本 9 → 10，`SAVE_SCHEMA_VERSION` 保持 26，未新增或改名任何存档字段。
**门禁是在主仓 `main` 上重跑的，不是沿用 worktree 的结果**：`typecheck`（`tsc -b`）、`lint`（需加忽略项，见本节末）、`test`（198 文件 / 1,738 测试）、`changelog:check`（v4.82.0，8 条）、`docs:check`（v4.82.0，86,162 行 / 317 文件 / 198 测试文件）、`scripts:check`、`audio:check`（9 轨 / 2.90 MiB）、`audit:player-performance`（10 种子 × 100 季、采样 S81–100，`passed: true`，中位跨度 6.6 / P90 跨度 7.3 对上限 8，异常 0，前二十低置信 0）、`BUILD_TARGET=personal editions:check`（`passed: true`，135 文件 / 318 模块）、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）。
体积预算实测：entryJs 194,273 / 210,000（gzip 61,405 / 66,000）、initialJs 510,082 / 515,000（gzip 173,902 / 176,000，26 个块）、CSS 201,970 / 204,000（gzip 30,994 / 31,744）、PWA 预缓存 93 条 / 2,089,360 字节（上限 94 条 / 2,150,000）。相对 v4.81.0 的 173,669 gzip，首屏涨 233 字节，余量 2,098。
切换后 `current` 指向 `v4.82.0-5524d50-20261127`，`previous` 保留 `v4.81.0-7ae209e-20261127` 供回滚。
发布包 4,926,194 字节，SHA-256 `300de101651fa834f3c686a867d6f85eef0becbdc19154cdd45bb2adc5cd3600`，上传前后本地与服务器各复算一次一致；服务器 135 个文件逐个复算与本地清单零差异（比对时两端都须 `LC_ALL=C sort`，否则 macOS 的 BSD sort 与 GNU sort 会给出假的 diff）。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.82.0 且 buildId 为 `5524d504…`，`index.html` last-modified 为 2026-11-27 02:30:58 GMT（= 北京时间 10:30:58，与切换时刻对应）且与本地构建哈希一致（`b5e357c5…`），HTTP→HTTPS 301、`/settings` 200、`sw.js` 200、缺失资产 404、`.vite/manifest.json` 404 均正常，`index.html` 引用的 29 个资产从线上下载复算零不一致且全部 200，`releases` 22 个、`shared/assets` 保留 1171 个旧哈希资产。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（worker 启动时间仍是 2026-11-14 03:49:35），磁盘可用 22 GB。发布前资源记录：`/www/backups/football-deploy/20261127-103059-003655-activate-personal`。私有上传目录：`/www/server/football-deploy/incoming/v4.82.0-5524d50-20261127/`。
本轮没有做浏览器实测：改动是评分口径，没有界面表面，证据是 231,866 行同口径重采样、10 种子审计与六项新单元测试。
同机其他站未受影响：参赛版 `current` 仍指向 `v4.61.11-09a5984-20260925`（时间戳 2026-09-25 19:25），`/version.json` 仍读 4.61.11、`/healthz` 仍返回 `football-contest-ok`。没有修改 Nginx 配置、DNS、证书、续签任务、博客或 Vercel。
2026-11-27 00:56（北京时间）已更新**个人版**，应用版本 **4.81.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/7ae209e` 构建（`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`GITHUB_SHA` 为完整提交号），只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。
这一版把标签体系扩成两层（性格 0-2 + 风格 0-1，5 个新性格标签 + 9 个风格标签接进模拟层五个既有权重，新增雇佣兵标签），浪子改为挂牌找买家并修掉同一转会窗重复转会，评分口径连升两级（v8 前锋加关键传球、中场加拦截解围并修稀疏先验方向；v9 被拒项是常数改为对超集打分、锚点按风格标签撑宽后的真实分布重采样、位置价值权重在留出集重解），修掉黄牌系统两条玩家可见的规则错误（单场第二黄罚下、黄牌计数不再被停赛闸门清零），并把赛季收官仪式从一页扩成三页翻页、杯赛加决赛最佳球员与赛事金靴。`SAVE_SCHEMA_VERSION` 保持 26，评分版本 7 → 9。
切换后 `current` 指向 `v4.81.0-7ae209e-20261127`，`previous` 保留 `v4.80.0-32b3d1b-20261126` 供回滚。
发布包 4,924,060 字节，SHA-256 `8d0bfc89c2ad015665d746abca96a4dbc52c1cacd85f6ad520630652831071ac`，服务器 135 个文件逐个复算与本地清单零差异。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.81.0 且 buildId 为 `7ae209e8…`，`index.html` last-modified 为 2026-11-26 16:56:18 GMT（= 北京时间 00:56:18）且与本地构建哈希一致，HTTP→HTTPS 301、`/settings` 200、`sw.js` 200、缺失资产 404、`.vite/manifest.json` 404 均正常，`index.html` 引用的 27 个资产从线上下载复算零不一致，`releases` 21 个、`shared/assets` 保留 1114 个旧哈希资产。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（worker 启动时间仍是 2026-11-14 03:49:35），磁盘可用 22 GB。
**首屏体积预算这一轮抬了**：标签表被比赛模拟器每场读取，从 game-store 可达，没有可挂的懒加载边界，落成共享块 `player-observation-*.js`（33,358 字节 / 11,034 gzip），并把此前只被懒加载路由引用的 `award-scoring` 与 `player-marginal-impact` 一起提升进首屏。实测首屏 JS gzip 173,669 / 176,000、原始 509,593 / 515,000（26 个块），入口 JS gzip 61,406 / 66,000 未动，CSS 201,970 / 204,000，PWA 预缓存 93 条 / 2,088,871 字节。上一轮 v4.78.0 记的「下一轮应回收而不是再抬」因此没有兑现，理由与取舍写在 `src/config/performance-budgets.ts` 里。
本轮没有做浏览器实测：收官仪式三页由组件测试覆盖翻页与末页关闭，但没有人在浏览器里看过它翻页。

2026-11-25 00:31（北京时间）已更新**个人版**，应用版本 **4.78.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。
本次从干净的 `main/cb08151` 构建，只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。
这一版重做赛季评分与评奖口径：评分锚点从 18 组换成 54 组（位置 × 联赛级别分别采样），100 分封顶放开到 120，出勤不再按分钟计（出勤分内层分钟占比 0.60→0.25、出场率 0.40→0.75，外层权重 0.20→0.15、位置表现 0.70→0.75，置信度参考 900→600 分钟），后卫权重按实测轻调。
同种子 698104882 跑 20 季（1,033 窗口 / 9,418 场）与 4.77.2 的 A/B 实测：比赛结果摘要、rngState、三级积分榜、射手榜前 25 全部一致，奖项归属 53/140 变化、金靴 0/20 不变——模拟层零改动，评奖结果重排。`SAVE_SCHEMA_VERSION` 保持 26。
切换后 `current` 指向 `v4.78.0-cb08151-20261125`，`previous` 保留 `v4.77.2-19505bd-20261120` 供回滚。
发布包 4,905,422 字节，SHA-256 `d9fd3b660745d6877f6161c1794c4b7218c2808c76f36d8328537ee9aa31c85d`，服务器 134 个文件逐个复算与本地清单零差异。
线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.78.0 且 buildId 为 `cb081511…`，`index.html` last-modified 为 2026-11-24 16:31:40 GMT（= 北京时间 00:31:40），HTTP→HTTPS 301、`/settings` 200、`sw.js` 200、缺失资产 404、`.vite/manifest.json` 404 均正常，`releases` 18 个、`shared/assets` 保留 932 个旧哈希资产。
发布脚本切换前 `nginx -t` 通过；Nginx 未重启（worker 启动时间仍是 2026-11-14 03:49:35），磁盘可用 22 GB。
**首屏 JS gzip 只剩 208 字节余量**（159,792 / 160,000，入口 61,382 / 66,000，CSS 30,559 / 31,744，PWA 预缓存 92 项已满 / 2,074,140 字节），下一轮应回收而不是再抬。

2026-11-20 01:16（北京时间）已更新**个人版**，应用版本 **4.77.2**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。本次从干净的 `main/19505bd` 构建，只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。这一版修洲际杯比赛日显示：赛历构建时只给洲际杯留窗口位置而不填对局，推进逻辑也只在打完一轮之后回写当前窗口、从不预填下一个，于是每个洲际杯比赛日在推进之前都读不到对局——主页显示「本阶段无比赛安排」，赛历没有场次计数，也锁不了焦点战，因而看不了洲际杯直播。现在建赛季时填入第一个洲际杯窗口、每打完一轮预填下一个，读档时还会按杯赛状态补填已经停在洲际杯窗口的旧存档。切换后 `current` 指向 `v4.77.2-19505bd-20261120`，`previous` 保留 `v4.77.1-42b2bd0-20261120` 供回滚。发布包 4,902,713 字节，SHA-256 `1e363c5014162c01dd78354936273c889f988eb4f06dbb82dac67ec179dc73eb`，服务器 134 个文件逐个复算与本地清单零差异。线上核验：`/healthz` 返回 `football-personal-ok`，`/version.json` 读 4.77.2 且 buildId 为 `19505bd…`，`index.html` last-modified 为 2026-11-19 17:16:31 GMT，HTTP→HTTPS 301、`/settings` 200、`sw.js` 200、缺失资产 404 均正常，`shared/assets` 保留 885 个旧哈希资产。

2026-11-20 00:23（北京时间）已更新**个人版**，应用版本 **4.77.1**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。本次从干净的 `main/42b2bd0` 构建，只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换，`current` 软链时间戳仍是 2026-09-25 19:25。这一版是热修：4.77.0 带着一个 P0 路由回归上线——侧边栏切换大概率不换页，线上实测 18 次导航里 14 次卡住，且卡住之后无法恢复。切换后 `current` 指向 `v4.77.1-42b2bd0-20261120`，`previous` 保留 `v4.77.0-031dcc9-20261119` 供回滚。发布包 4,903,127 字节，SHA-256 `40b44c787bfcd1f6d2c398588f921614fb675565936c6bf522b6a9adf1cc15dc`，服务器 134 个文件逐个复算与本地清单零差异。修复后线上复测：两轮共 36 次侧边栏导航，0 次卡住。

上一轮 2026-11-19 23:56 从 `main/031dcc9` 只更新个人版至 **4.77.0**，即转播层事实一致性那一轮（13 条全部在表现层）；它在 27 分钟后被本轮热修替换。发布包 4,901,954 字节，SHA-256 `95a16d280b026266861033163337a3147bc1eea1007e107384a5f9d1fbd25b5a`。

2026-11-19 00:13（北京时间）已更新**个人版**，应用版本 **4.76.0**，公开品牌为《下一季见：足球编年史》，继续开启 ICP 页脚。本次从干净的 `main/194877f` 构建，只更新 `football.dyp02.vip`；参赛版 `cup.dyp02.vip` 未构建、未上传、未切换。这一轮是 v4.75.0 与 v4.76.0 两次界面打磨合并成一次发布——前者修转播演出，后者修交互与视觉。

上一轮 2026-11-17 23:53 从 `main/3ef5bb9` 只更新个人版至 **4.73.0**，一次上线 4.68.0 至 4.73.0 六个版本，中间没有单独发过。

再上一轮 2026-11-17 00:39 从 `main/18c3e76` 只更新个人版至 **4.67.0**；再上一轮 2026-11-13 18:35 从 `main/da77554` 只更新个人版至 **4.66.0**；再上一轮 2026-11-12 23:53 从 `main/a26dae8` 只更新个人版至 **4.65.0**；更早 2026-11-12 01:00 从 `main/6af5017` 只更新个人版至 **4.64.0**；2026-11-11 19:11 从 `main/ba91c95` 至 **4.63.0**、15:44 从 `main/f0956e2` 至 **4.62.0**；2026-09-25 19:25 从 `main/09a5984` 同时更新两版至 **4.61.11**。

| 用途 | 地址 | 服务器目录 | Nginx 配置 |
| --- | --- | --- | --- |
| 个人版 | https://football.dyp02.vip | `/www/wwwroot/apps/football-personal` | `/www/server/panel/vhost/nginx/football-personal.conf` |
| 参赛版 | https://cup.dyp02.vip | `/www/wwwroot/apps/football-contest` | `/www/server/panel/vhost/nginx/football-contest.conf` |
| 原博客，保留 | https://www.dyp02.vip | 未改博客目录或数据库 | `/www/server/panel/vhost/nginx/www.dyp02.vip.conf`，仅补 ACME 验证路由 |

两个游戏站均为本地构建的静态文件，由宿主机 Nginx 提供。共用 80/443，按域名区分；没有新 Node 进程、Docker 容器或内部端口。原有 3000、3001、8080、8443、8444 未复用。DNS 新增 football、cup 两条 A 记录，指向 82.156.137.232，TTL 600；原 www 记录未改。

## 目录怎么用

每个游戏目录的结构相同：

```text
football-personal/ 或 football-contest/
  current -> releases/当前版本     对外提供网页
  previous -> releases/上次版本    记录切换前的版本
  releases/                       每次发布新增目录，不覆盖旧包
  shared/assets/                  本版历次哈希资源，供旧页面和回滚使用
```

两版的 assets 不共用，不要把个人包混入参赛目录。不要直接编辑 current 内的文件，也不要清空 releases/shared。回滚演练留下的 `-recovery-check` 是同一产物的副本，不是另一套游戏代码。

- 运维脚本、README、上传包、源码补丁：`/www/server/football-deploy`，root 私有，网站不能访问。
- 配置备份和变更前资源记录：`/www/backups/football-deploy`。
- 访问/错误日志：`/www/wwwlogs/football-personal.*.log`、`football-contest.*.log`。
- 游戏 ACME 验证目录：`/www/wwwroot/apps/_acme/.well-known/acme-challenge`。
- 日志轮转：`/etc/logrotate.d/football-static`，每日轮转、保留 14 份，并设 20 MB 阈值。

## 当前发布来源（4.76.0，仅个人版）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `194877f73bd4695407a503642f90eb8a8ffdb5ad`。构建前后与发布前均确认工作区干净、提交未变；本节为切换完成后补写的运维记录，不是附加游戏源码。
- **本轮是快进合并，不是 `--no-ff`**：`main` 原本就是 `feat/youth-balance` 的祖先，12 个提交（`48d27fb` 至 `194877f`）零冲突直接快进，合并后 `main` 的 HEAD 即 `194877f`，历史保持线性，没有产生合并提交。与 4.64.0 至 4.67.0 一样：源码先合并并推送到 `origin/main`（`084f723..194877f`）再构建发布，发布来源就是 `main` 的 HEAD，而不是未合并的特性分支。特性分支 `feat/youth-balance` 本轮未推送到远端。
- **门禁是在主仓 `main` 上重跑的，不是沿用 worktree 的结果**：`typecheck`（`tsc -b`）、`lint`（需加忽略项，见本节末）、`test`（196 文件 / 1,678 测试）、`docs:check`（v4.76.0，83,424 行 / 315 文件 / 196 测试文件）、`changelog:check`（v4.76.0，23 条）、`scripts:check`、`audio:check`（9 轨 / 2.90 MiB）、`BUILD_TARGET=personal editions:check`（`passed: true`，134 文件 / 316 模块）、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）。
- 体积预算实测：entryJs 194,226 / 210,000（gzip 61,385 / 66,000）、initialJs 468,873 / 480,000（gzip 159,406 / 160,000）、CSS 198,195 / 199,500（gzip 30,543 / 31,744）、PWA 预缓存 92 项 / 2,068,676 字节（上限 92 项 / 2,150,000）。**initialJs gzip 只剩 594 字节余量**，下一轮应回收而不是再抬。
- **本轮只发布个人版。** 参赛版未构建、未上传、未切换；切换后重新读取 `https://cup.dyp02.vip/version.json`，实测仍为 `4.61.11 / contest:three-shores-v1:contest:09a59843ae00b449ef53a63c3bef59530d90c687`，`/healthz` 仍返回 `football-contest-ok`，参赛版 `current` 软链保持 `v4.61.11-09a5984-20260925`（时间戳仍为 2026-09-25 19:25）未变。参赛版不随本轮升级仍是刻意的：它停在存档 schema 25，升到 26 会让参赛版旧存档被版本门禁拒绝，而参赛版按现有规则关闭手动导入，玩家无法自救。
- 个人版 `current`：`v4.76.0-194877f-20261119`；`previous`：`v4.73.0-3ef5bb9-20261117`。实际切换 2026-11-19 00:13:02。
- 本机 Node 22.22.2 / pnpm 10.34.5 构建，ICP 开启、audit 关闭：`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 取自 `git rev-parse HEAD`。产物身份 `personal:personal-v1:personal:194877f73bd4695407a503642f90eb8a8ffdb5ad`，134 文件 / 316 模块。上传后在服务器端复算 SHA-256 与本地一致，再原子切换；脚本切换前执行 `nginx -t` 并通过。旧 release 与旧哈希资源保留（`releases` 15 个、`shared/assets` 809 个）。
- `SAVE_SCHEMA_VERSION` 保持 26，未升版，没有新增或改名单制存档字段（`game-store.ts` 本轮只加了推进循环的 yield，`match-presentation.ts` 新增的 `MatchBallTouchCue` 是不落盘的瞬时呈现类型），4.73.0 存档可直接继续。**同一种子仍然复现 4.73.0 的世界**：4.74.0 至 4.76.0 全部是演出层与界面层改动，不读取也不消耗模拟随机数。旧存档里已有的球员、名次与历史随存档保存、不受影响。
- 发布前资源记录：`/www/backups/football-deploy/20261119-001303-130745-activate-personal`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.76.0-194877f-20261119/`（`mkdir -m 700`），只含 `personal.tar.gz`（4,901,860 字节，SHA-256 `57a19ae168ef56b41121127d7a3ff68a0a282e9b746c24bab6c6261bb1fc4d08`），不上传源码、凭据或数据库。
- 发布后线上核验：`/healthz` 返回 `football-personal-ok`；`/version.json` 为 4.76.0 且 buildId 与构建身份一致；`index.html` 的 `last-modified` 为 2026-11-18 16:13:02 GMT（= 北京时间 2026-11-19 00:13:02，与切换时刻对应）；HTTP→HTTPS 301、SPA 深链接 `/settings` 200、缺失资产 404、`.vite/manifest.json` 404、`sw.js` 200 均通过。
- 产物一致性比对：在服务器 release 目录对全部 **134 个文件**逐个复算 SHA-256，与打包前的本地清单排序后 `diff` **零差异**。确认线上就是本次构建的产物，没有旧缓存或混包。
- **试玩边界：本轮在发布前用生产包做过桌面浏览器冒烟试玩**（`vite preview` 起 `dist/personal` 于 4191 端口，绑 IPv6，须用 `localhost` 访问）：欢迎页 → 选「挑战者 · 大同」→ 建宇宙 → 赛季开幕窗口，全程控制台零 warning 零 error；随后巡检 `/search`、`/players`、`/transfers`、`/history` 四条路由，均正常渲染且横向溢出为 0。**本轮三项改动的运行态证据**：构建产物中 `.focus\:outline-none` 出现 **0 次**（上一轮为 12 次）；按压规则 `.app-route-content :where(a,button,[role=button],summary):not(:disabled):active{filter:brightness(1.13)}` 在产物中且**不在任何 `@media (hover: none)` 内**（该媒体查询在 CSS 中已 0 次）；赛季进度条实测 `transform: matrix(0, 0, 0, 1, 0, 0)`、`transform-origin: 0px 1.5px`、`transition-property: transform`、`width: 1032px`（满宽 + scaleX；赛季刚开始，进度为 0 正确）。线上域名另做只读复核：CSS 191,645 字节与本地逐字节一致，三条规则同样在位，控制台零错误。**仍未做真机试玩**，也没有在线上域名上推进完整赛季。
- **本轮遗留、已记录待下一轮处理**：焦点环颜色统一到 `var(--focus-ring)` 时漏掉三处——`NewsTicker.tsx:85` 与 `:111` 的 `focus-visible:outline-emerald-400`（硬编码翠绿），`AchievementToast.tsx:84` 的 `focus-visible:outline-none` + `focus-visible:ring-amber-300`（琥珀 box-shadow 环）。三处的焦点指示都存在、键盘可用，只是不走令牌；CSSOM 中因此仍残留 1 条 `outline-style: none` 规则。
- 同机其他站未受影响：参赛版 `current` 软链与时间戳未变。没有修改 Nginx 配置、DNS、证书、续签任务、博客、history-war、office-signal-relay 或 Vercel。发布脚本在切换前执行 `nginx -t` 并通过。腾讯云仍为手动部署。

## 当前发布来源（4.73.0，仅个人版）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `3ef5bb91550c1efad73c10da0607d3831ec857f1`。构建前后与发布前均确认工作区干净、提交未变；本节为切换完成后补写的运维记录，不是附加游戏源码。
- **本轮是快进合并，不是 `--no-ff`**：`main` 原本就是 `feat/youth-balance` 的祖先，12 个提交零冲突直接快进，合并后 `main` 的 HEAD 即 `3ef5bb9`，历史保持线性，没有产生合并提交。与 4.64.0 至 4.67.0 一样：源码先合并并推送到 `origin/main`（`a6ff29e..3ef5bb9`）再构建发布，发布来源就是 `main` 的 HEAD。特性分支 `feat/youth-balance` 本轮未推送到远端。
- **本轮一次上线六个版本（4.68.0 → 4.73.0），中间没有单独发过。** 除一个引擎侧修复外，全部是动画直播的演出层改动：门将扑救看得见、紧张感与危险度分开、观众和 tifo 会动（4.68.0）；呈现与音频层（4.69.0）；用模拟自己的总数填满无球时段、传球高度按性质给上限（4.70.0）；进球有 8–10 脚铺垫、射门前不再干等（4.71.0）；球员不再瞬移、速度回到真人区间（4.72.0）；射手跑进禁区、球不再从没人站的地方打出去（4.73.0）。引擎侧那一条是精英互换现在为**双方**都写入转会记录（`e5b60cb`）：此前只写转入腿，转出球员会留在一个与自己最新转会记录矛盾的球队里，世界校验器报 `transfer_latest_squad_mismatch`（3 种子 × 25 赛季实测：修前 16 个赛季告警 / 16 条，修后 0）；两条腿通过新增的可选字段 `TransferRecord.swapPartnerId` 互相指名，转会页因此能把它渲染成一笔交易。
- **门禁是在主仓 `main` 上重跑的，不是沿用 worktree 的结果**：`typecheck`、`lint`（需加忽略项，见本节末）、`test`（193 文件 / 1,663 测试）、`docs:check`（v4.73.0，82,134 行 / 313 文件 / 193 测试文件）、`changelog:check`（v4.73.0，5 条）、`scripts:check`、`audio:check`、`BUILD_TARGET=personal editions:check`（`passed: true`，132 文件 / 314 模块）、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）。
- **本轮只发布个人版。** 参赛版未构建、未上传、未切换；切换后重新读取 `https://cup.dyp02.vip/version.json`，实测仍为 `4.61.11 / contest:three-shores-v1:contest:09a59843ae00b449ef53a63c3bef59530d90c687`，`/healthz` 仍返回 `football-contest-ok`，参赛版 `current` 软链保持 `v4.61.11-09a5984-20260925`（时间戳仍为 2026-09-25 19:25）未变。参赛版不随本轮升级仍是刻意的：它停在存档 schema 25，升到 26 会让参赛版旧存档被版本门禁拒绝，而参赛版按现有规则关闭手动导入，玩家无法自救。
- 个人版 `current`：`v4.73.0-3ef5bb9-20261117`；`previous`：`v4.67.0-18c3e76-20261117`。实际切换 23:53:50。
- 本机 Node 22.22.2 / pnpm 10.34.5 构建，ICP 开启、audit 关闭：`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 取自 `git rev-parse HEAD`。产物身份 `personal:personal-v1:personal:3ef5bb91550c1efad73c10da0607d3831ec857f1`，132 文件 / 314 模块。上传后在服务器端复算 SHA-256 与本地一致，再原子切换。旧 release 与旧哈希资源保留（releases 13 个、`shared/assets` 735 个）。
- 体积预算全部通过，**本轮没有调整任何预算**：入口 JS gzip 62,211 / 66,000；首屏 JS 图 gzip **159,079 / 160,000（余量只剩 921 字节，是本轮最紧的一项，也比 4.67.0 的 1,270 字节更紧）**；CSS gzip **30,224 / 30,720（余量 496 字节）**；图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000；PWA 预缓存 **90 项（上限 90，已满）** / 2,057,411 字节（上限 2,150,000）。预缓存条目上限在 4.69.0 由 89 抬到 90（仪式层的 lazy 边界让 React 成为共享 chunk），本轮没有再动。**这三项余量已经很紧，下一轮往首屏加代码会直接卡门禁。**
- `SAVE_SCHEMA_VERSION` 保持 26，未升版，没有新增或改名单制存档字段，4.67.0 存档可直接继续。**同一种子仍然复现 4.67.0 的世界**：4.68.0 至 4.73.0 的演出层改动不读取也不消耗模拟随机数；引擎侧唯一的改动是转会记录多写一条腿（`swapPartnerId` 是可选字段，不改存档形状），赛季奖项只改了两个 Tailwind 颜色值。「同种子同宇宙」在 4.73.0 内部仍然成立，旧存档里已有的球员、名次与历史随存档保存、不受影响。
- 发布前资源记录：`/www/backups/football-deploy/20261117-235350-435632-activate-personal`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.73.0-3ef5bb9-20261117/`（`mkdir -m 700`），只含 `personal.tar.gz`（4,885,889 字节，SHA-256 `77975f97308d4babc29efb38a85c3436d2d86d69d4d1c71cc333665c50f3fd8a`），不上传源码、凭据或数据库。
- 发布后线上核验：`/healthz` 返回 `football-personal-ok`；`/version.json` 为 4.73.0 且 buildId 与构建身份一致；`index.html` 的 `last-modified` 为 2026-11-17 15:53:50 GMT（= 北京时间 23:53:50，与切换时刻对应）；服务器 release 目录 132 文件，与本地 `dist/personal` 一致。
- 产物一致性比对做了两层：先把 `index.html` 引用的 26 个资产逐个下载并复算 SHA-256，与本地**全部一致**（26 项全 OK，无 mismatch、无本地缺项）；再在服务器 release 目录对全部 **132 个文件**逐个复算 SHA-256，与打包前的本地清单排序后 `diff` **零差异**。确认线上就是本次构建的产物，没有旧缓存或混包。
- **试玩边界：本轮在发布前用生产包做过桌面浏览器试玩**（`vite preview` 起 `dist/personal`），在同一场 3-0 归档回放上量到：全场 249 秒（4.72.0 为 235 秒），45 次采样渲染档位全为 `full`，控制台零 warning 零 error，网络零 failed 零 4xx/5xx；六脚射门全部落在 12.1–24.6 米（中位数 18.0），射手离出手点最远 4.6 米，传球球速 p95 27.1、最大 35.2 米/秒。**作者本人尚未试玩 4.73.0**——本轮是按 4.72.0 的试玩反馈改的，改完只做了自动量测。**仍未做真机试玩**，也没有在线上域名上推进完整赛季。
- 同机其他站未受影响：参赛版 `current` 软链与时间戳未变。没有修改 Nginx 配置、DNS、证书、续签任务、博客、history-war、office-signal-relay 或 Vercel。发布脚本在切换前执行 `nginx -t` 并通过。腾讯云仍为手动部署。
- **本轮 lint 仍需额外的忽略项。** 与 4.64.0 至 4.67.0 相同：在 `main` 根目录跑 `eslint .` 会连 `.worktrees/` 下的其他工作树一起扫描，报错全部来自其他 worktree 的临时脚本，不在本次源码内。加 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'` 后为 0 错。这是 main 根目录的既有现象，不是 4.73.0 引入的，也仍未在 eslint 配置里固化。

## 上次发布来源（4.67.0 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `18c3e7646379415b70c11607b7daf1c99d80a352`。构建前后与发布前均确认工作区干净、提交未变；本节为切换完成后补写的运维记录，不是附加游戏源码。
- **本轮是快进合并，不是 `--no-ff`**：`main` 原本就是 `feat/youth-balance` 的祖先（`git rev-list --left-right --count main...feat/youth-balance` 为 `0 25`），27 个提交零冲突直接快进，合并后 `main` 的 HEAD 即 `18c3e76`，历史保持线性，没有产生合并提交。与 4.64.0、4.65.0、4.66.0 一样：源码先合并并推送到 `origin/main`（`ec26f56..18c3e76`）再构建发布，发布来源就是 `main` 的 HEAD。特性分支 `feat/youth-balance` 本轮未推送到远端。
- **本轮的发版陈述分两段写，与 4.66.0 同一套做法**：release 提交 `cca235b` 里的 README 与 current-status 写的是「未合并、未部署」，真实的合并 hash 与线上 release id 由部署完成后的 `docs(release)` 提交回填。原因是自引用——提交哈希在写这份文档时还不存在。
- **门禁是在主仓 `main` 上重跑的，不是沿用 worktree 的结果**：`typecheck`、`lint`（需加忽略项，见本节末）、`docs:check`（v4.67.0，77,259 行 / 294 文件 / 180 测试文件）、`changelog:check`（v4.67.0，14 条；另以 `CHANGELOG_BASE=ec26f56` 复跑）、`scripts:check`、`test`（180 文件 / 1,486 测试）、`BUILD_TARGET=personal editions:check`（`passed: true`，128 文件 / 293 模块）、`BUILD_TARGET=personal budgets:check`（`passed: true`，`violations: []`）。
- **本轮只发布个人版。** 参赛版未构建、未上传、未切换；切换后重新读取 `https://cup.dyp02.vip/version.json`，实测仍为 `4.61.11 / contest:three-shores-v1:contest:09a59843ae00b449ef53a63c3bef59530d90c687`，`/healthz` 仍返回 `football-contest-ok`，参赛版 `current` 软链保持 `v4.61.11-09a5984-20260925`（时间戳仍为 2026-09-25 19:25）未变。参赛版不随本轮升级仍是刻意的：它停在存档 schema 25，升到 26 会让参赛版旧存档被版本门禁拒绝，而参赛版按现有规则关闭手动导入，玩家无法自救。
- 个人版 `current`：`v4.67.0-18c3e76-20261117`；`previous`：`v4.66.0-da77554-20261113`。实际切换 00:39:52。
- 本机 Node 22.22.2 / pnpm 10.34.5 构建，ICP 开启、audit 关闭：`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 取自 `git rev-parse HEAD`。产物身份 `personal:personal-v1:personal:18c3e7646379415b70c11607b7daf1c99d80a352`，128 文件 / 293 模块。上传后在服务器端复算 SHA-256 与本地一致，再原子切换。旧 release 与旧哈希资源保留。
- 体积预算全部通过，**本轮没有调整任何预算**：入口 JS gzip 62,088 / 66,000；首屏 JS 图 gzip **158,730 / 160,000（余量只剩 1,270 字节，是本轮最紧的一项，也比 4.66.0 的 1,726 字节更紧）**；CSS gzip 29,080 / 30,720；图片应用内 809,684 / 1,050,000、部署总量 1,278,877 / 2,400,000；PWA 预缓存 **89 项（上限 89，已满）** / 2,022,259 字节（上限 2,150,000）。预缓存条目上限在本线开发中由 88 抬到 89（俱乐部经营风格 doctrine 成为 season-end / season-manager / transfer-decision 与球队页共享 chunk），本轮没有再动。转播机位与体育场代码全部在 `MatchLive` 路由 chunk（138.48 kB / gzip 46.39 kB），不计入首屏 JS 图。
- `SAVE_SCHEMA_VERSION` 保持 26，未升版，没有新增或改名单制存档字段，4.66.0 存档可直接继续。**但本轮起同一种子不再复现 4.66.0 的世界**：这是这条线上第一次改动引擎，转会市场的动态分位与潜力通道、声望的五条回落路径、俱乐部经营风格四轴漂移、青训水平与天赋时代、阵容目标与三条补员通道、破产甩卖的 70%–120% 随机定价都会消耗随机数。「同种子同宇宙」在 4.67.0 内部仍然成立，旧存档里已有的球员、名次与历史随存档保存、不受影响。
- 发布前资源记录：`/www/backups/football-deploy/20261117-003952-533420-activate-personal`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.67.0-18c3e76-20261117/`（`mkdir -m 700`），只含 `personal.tar.gz`（4,498,519 字节，SHA-256 `fd23104f97cf14a8ead0e78790e5e3e0fe08ec0ffd69ab99edd11adb20ddac24`），不上传源码、凭据或数据库。
- 发布后线上核验：`/healthz` 返回 `football-personal-ok`；`/version.json` 为 4.67.0 且 buildId 与构建身份一致；`index.html` 的 `last-modified` 为 2026-11-16 16:39:52 GMT（= 北京时间 11-17 00:39:52，与切换时刻对应）；服务器 release 目录 128 文件，与本地 `dist/personal` 一致。
- 产物一致性比对：把 `index.html` 引用的 27 个资产（含 `sw.js`、`version.json`、`manifest.webmanifest`）逐个下载并复算 SHA-256，与本地 **全部一致**（ok=27、mismatch=0、local_missing=0、net_err=0）。确认线上就是本次构建的产物，没有旧缓存或混包。
- **试玩边界：本轮在发布前用 `main` 构建的生产包做过桌面浏览器试玩**（`vite preview` 起 `dist/personal` 于 4186 端口）：欢迎页建宇宙 → 赛季开幕窗口 → 锁定焦点战 → 推进并无剧透观战 → 焦点直播 → 关闭 → 战报 → 返回比赛日 → 再锁再进直播，全程控制台零错误零告警。R1 岛津众城 3:0 大同队一场有三个进球并正常打到全场结束、比赛归档完成，这是 4.65.0 起就存在、本轮修掉的进球场景死锁的正面证据。R2 楚门世界 2:0 大同队直播进行中实测 **120fps**（479 帧 / 4,005ms），20 次 200ms 采样中 19 次画面不同。**仍未做真机试玩**，也没有在线上域名上推进完整赛季。
- 同机其他站未受影响：参赛版 `current` 软链与时间戳未变。没有修改 Nginx 配置、DNS、证书、续签任务、博客、history-war、office-signal-relay 或 Vercel。发布脚本在切换前执行 `nginx -t` 并通过。腾讯云仍为手动部署。
- **本轮 lint 仍需额外的忽略项。** 与 4.64.0、4.65.0、4.66.0 相同：在 `main` 根目录跑 `eslint .` 会连 `.worktrees/` 下的其他工作树一起扫描，报错全部来自其他 worktree 的临时脚本，不在本次源码内。加 `--ignore-pattern `output/**` --ignore-pattern `.worktrees/**`` 后为 0 错。这是 main 根目录的既有现象，不是 4.67.0 引入的，也仍未在 eslint 配置里固化。

## 上次发布来源（4.66.0 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `da77554e48f2465b66316ae405510a8be910aec4`。构建前后与发布前均确认工作区干净、提交未变；本节为切换完成后补写的运维记录，不是附加游戏源码。
- 本轮把 `feat/player-center-redesign` 以 `--no-ff` 并入 `main`，合并提交即 `da77554`，零冲突；合并后 `git diff feat/player-center-redesign main` 为空，确认合并未引入额外改动。**与 4.64.0、4.65.0 一样：源码先合并并推送到 `origin/main`（`7257be5..da77554`）再构建发布，发布来源就是 `main` 的 HEAD，而不是未合并的特性分支。** 特性分支 `feat/player-center-redesign` 本轮未推送到远端。
- **门禁是在主仓 `main` 上重跑的，不是沿用 worktree 的结果**：`typecheck`、`lint`（需加忽略项，见本节末）、`docs:check`（v4.66.0，72080 行 / 280 文件 / 173 测试文件）、`changelog:check`（v4.66.0，10 条）、`scripts:check`、`test`（173 文件 / 1,376 测试）、`editions:check`（`passed: true`，127 文件 / 279 模块）、`budgets:check`（`passed: true`，`violations: []`）。
- **本轮只发布个人版。** 参赛版未构建、未上传、未切换；切换后重新读取 `https://cup.dyp02.vip/version.json`，实测仍为 `4.61.11 / contest:three-shores-v1:contest:09a59843ae00b449ef53a63c3bef59530d90c687`，参赛版 `current` 软链保持 `v4.61.11-09a5984-20260925`（时间戳仍为 2026-09-25 19:25）未变。参赛版不随本轮升级仍是刻意的：它停在存档 schema 25，升到 26 会让参赛版旧存档被版本门禁拒绝，而参赛版按现有规则关闭手动导入，玩家无法自救。
- 个人版 `current`：`v4.66.0-da77554-20261113`；`previous`：`v4.65.0-a26dae8-20261112`。实际切换 18:35:15。
- 本机 Node 22.22.2 / pnpm 10.34.5 构建，ICP 开启、audit 关闭：`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 取自 `git rev-parse HEAD`。产物身份 `personal:personal-v1:personal:da77554e48f2465b66316ae405510a8be910aec4`，127 文件 / 279 模块。上传后在服务器端复算 SHA-256 与本地一致，再原子切换。旧 release 与旧哈希资源保留。
- 体积预算全部宽裕，**本轮没有调整任何预算**：`budgets:check` 的 `violations` 为空。实测入口 JS gzip 62,084 / 66,000；首屏 JS 图 gzip **158,274 / 160,000（余量只剩 1,726 字节，是本轮最紧的一项）**；CSS gzip 28,991 / 30,720；图片 1,278,877 / 2,400,000；PWA 预缓存 88 项 / 1,984,389 字节（上限 88 项 / 2,150,000 字节）。镜头代码在 `MatchLive` 路由 chunk（122.27 kB / gzip 39.82 kB），不计入首屏 JS 图。
- `SAVE_SCHEMA_VERSION` 保持 26，未升版，没有新增或改名单制存档字段，4.65.0 存档可直接继续。**但本轮起同一种子不再复现 4.65.0 的世界**：球员名字池扩容约 5 倍（不同全名 7,889 → 40,000，教练名 460 → 1,600），而取名与比赛模拟共用同一条随机流，随机数消耗随之改变。「同种子同宇宙」在 4.66.0 内部仍然成立，旧存档里已有的球员名随存档保存、不受影响。
- 发布前资源记录：`/www/backups/football-deploy/20261113-183515-758493-activate-personal`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.66.0-da77554-20261113/`（`mkdir -m 700`），只含 `personal.tar.gz`（4,486,884 字节，SHA-256 `39126a48ed3a1d01fdfcecd5d6949021236aeebb014098ae2fc7780f784dc53e`），不上传源码、凭据或数据库。
- 发布后线上核验：`/healthz` 返回 `football-personal-ok`；`/version.json` 为 4.66.0 且 buildId 与构建身份一致；`index.html` 的 `last-modified` 为 2026-11-13 10:35:15 GMT（= 北京时间 18:35:15，与切换时刻对应）；服务器 release 目录 127 文件，与本地 `dist/personal` 一致；线上 `assets/MatchLive-C7mZpqmT.js` 已下载复核，确认含本轮镜头取景钳位（`n-1>=.06` 触发、`+5/-5` 边距、`24` 外扩）、`#091b11` 底色预填与 `goalDepth` 取景框构造，即线上跑的就是带修复的产物。
- **试玩边界：本轮在发布前用 `main` 构建的生产包做过桌面浏览器冒烟试玩**（`vite preview` 起 `dist/personal`：开幕窗口 → 锁定焦点战 → 进入焦点直播，控制台零错误零告警），并在这份生产包上逐帧量化了镜头修复：抓 28 帧紧取景（zoom 1.41–1.61，实测上限 1.72），被攻球门一侧与画面边缘的间距**恒定为 10 设备像素**（画布背存 1284×849，逻辑宽 520，标称边距 5 逻辑单位 ≈ 12.3 设备像素，差值来自球门描边与球半径外溢），另一侧自由摆动 21–76 像素，28 帧透明像素数全为 0。**仍未做真机试玩**，也没有在线上域名上推进完整赛季。
- 同机其他站未受影响：参赛版 `current` 软链与时间戳未变。没有修改 Nginx 配置、DNS、证书、续签任务、博客、history-war、office-signal-relay 或 Vercel。发布脚本在切换前执行 `nginx -t` 并通过。腾讯云仍为手动部署。
- **本轮 lint 仍需额外的忽略项。** 与 4.64.0、4.65.0 相同：在 `main` 根目录跑 `eslint .` 会连 `.worktrees/` 下的其他工作树一起扫描，报错全部来自其他 worktree 的临时脚本，不在本次源码内。加 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'` 后为 0 错。这是 main 根目录的既有现象，不是 4.66.0 引入的，也仍未在 eslint 配置里固化。

## 上次发布来源（4.65.0 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `a26dae89d1e85acbff8fb995c27e80acaf9a33fb`。构建前后与发布前均确认工作区干净、提交未变；本节为切换完成后补写的运维记录，不是附加游戏源码。
- 本轮把 `feat/ovr-derived` 以 `--no-ff` 并入 `main`，合并提交即 `a26dae8`，零冲突；合并后 `git diff feat/ovr-derived main` 为空，确认合并未引入额外改动。**与 4.64.0 一样：源码先合并并推送到 `origin/main`（`28b7867..a26dae8`）再构建发布，发布来源就是 `main` 的 HEAD，而不是未合并的特性分支。** 特性分支 `feat/ovr-derived` 本轮未推送到远端。
- **门禁是在主仓 `main` 上重跑的，不是沿用 worktree 的结果**：`typecheck`、`lint`（需加忽略项，见本节末）、`docs:check`（v4.65.0，70563 行 / 275 文件 / 169 测试文件）、`changelog:check`（v4.65.0，6 条）、`scripts:check`、`test`（169 文件 / 1,325 测试）、`editions:check`（`passed: true`，127 文件）、`budgets:check`（`passed: true`，`violations: []`）。
- **本轮只发布个人版。** 参赛版未构建、未上传、未切换；切换后重新读取 `https://cup.dyp02.vip/version.json`，实测仍为 `4.61.11 / contest:three-shores-v1:contest:09a59843ae00b449ef53a63c3bef59530d90c687`，`/healthz` 仍返回 `football-contest-ok`，参赛版 `current` 软链保持 `v4.61.11-09a5984-20260925` 未变。参赛版不随本轮升级仍是刻意的：它停在存档 schema 25，升到 26 会让参赛版旧存档被版本门禁拒绝，而参赛版按现有规则关闭手动导入，玩家无法自救。
- 个人版 `current`：`v4.65.0-a26dae8-20261112`；`previous`：`v4.64.0-6af5017-20261112`。实际切换 23:53:54。
- 本机 Node 22.22.2 / pnpm 10.34.5 构建，ICP 开启、audit 关闭：`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 取自 `git rev-parse HEAD`。产物身份 `personal:personal-v1:personal:a26dae89d1e85acbff8fb995c27e80acaf9a33fb`，127 文件 / 274 模块；构建清单 `enableIcpFiling: true`、`siteUrl` 为个人域名。上传后在服务器端复算 SHA-256 与本地一致，再原子切换。旧 release 与旧哈希资源保留（releases 10 个、`shared/assets` 510 个）。
- 体积预算全部宽裕，**本轮没有调整任何预算**：`budgets:check` 的 `violations` 为空；PWA 预缓存条目 88（与 4.64.0 相同，上限 88）。
- `SAVE_SCHEMA_VERSION` 保持 26，未升版。4.64.0 存档可直接继续；按更新说明，OVR 在首个赛季结束时自动校正，球员身价在两三个赛季内收敛到新标尺。
- 发布前资源记录：`/www/backups/football-deploy/20261112-235354-794978-activate-personal`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.65.0-a26dae8-20261112/`（`mkdir -m 700`），只含 `personal.tar.gz`，不上传源码、凭据或数据库。
- 发布后线上核验：`/healthz` 返回 `football-personal-ok`；`/version.json` 为 4.65.0 且 buildId 与构建身份一致；`index.html` 的 `last-modified` 为 2026-11-12 15:53:54 GMT（= 北京时间 23:53:54，与切换时刻对应）；`sw.js` 预缓存清单 88 项，与预算一致；HTTP→HTTPS 301、SPA 深链接 `/settings` 200、缺失资产 404、`.vite/manifest.json` 404 均通过；4.64.0 的三个旧哈希资源（`AdvancedSearch-X-Z11neJ.js`、`advance-orchestration-70fF5Mni.js`、`advance-preferences-B6lcoq9b.js`）仍 200，支持尚未更新的旧页面与回滚。
- 产物一致性比对：`index.html` 与 `sw.js` 与本地 `dist/personal` 逐字节相同；再把 `index.html` 与 `sw.js` 引用的 87 个资产逐个下载并复算 SHA-256，与本地**全部一致**（ok=87、mismatch=0、local_missing=0、net_err=0）。确认线上就是本次构建的产物，没有旧缓存或混包。
- **试玩边界：本轮在发布前用 worktree 的生产构建包做过一次桌面浏览器冒烟试玩**（欢迎页 → 构建宇宙 → 推进 2 个窗口 → 球队中心 → 球员中心，控制台零告警零报错），但那不是从本次 `main` 构建的包，也没有推进完整赛季。**仍未做真机试玩**，也没有在发布后用线上包做浏览器验收。触屏手感、PWA 离线更新行为、存档版本门禁拒绝路径仍只有单元测试、构建门禁与发布后 HTTP 检查背书。
- 同机其他站未受影响：`www.dyp02.vip`、`canghai.dyp02.vip` 均 200。没有修改 Nginx 配置、DNS、证书、续签任务、博客、history-war、office-signal-relay 或 Vercel。发布脚本在切换前执行 `nginx -t` 并通过。宿主机 Nginx master 仍为 PID 17060、启动时间 2023-08-26 22:10:03，远早于本次发布，可确认未重启（另有容器内 PID 3479 / 2026-10-01 11:24:50 的 nginx master，非本次改动）。发布后磁盘可用 22 GB。腾讯云仍为手动部署。
- **本轮 lint 仍需额外的忽略项。** 与 4.64.0 相同：在 `main` 根目录跑 `eslint .` 会连 `.worktrees/` 下的其他工作树一起扫描，报错全部来自其他 worktree 的临时脚本，不在本次源码内。加 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'` 后为 0 错。这是 main 根目录的既有现象，不是 4.65.0 引入的，也仍未在 eslint 配置里固化。

```text
personal.tar.gz  8930fd0fab97245c220959667a4da8f2c8c590783b2e94465fd09ddc0692dd79
```

## 上次发布来源（4.64.0 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `6af5017f877c3cab05a55cba5b60bdf5c0c6e58a`。构建前后与发布前均确认工作区干净、提交未变；本节为切换完成后补写的运维记录，不是附加游戏源码。
- 本轮把 `feat/narrative-trim` 以 `--no-ff` 并入 `main`，合并提交即 `6af5017`，两个父提交为 `968d7f3 release: v4.64.0 — 赛季开幕窗口与叙事减法` 与 `0645329 docs: v4.64.0 发版陈述改为已合入 main`。合并零冲突；合并后 `HEAD^{tree}` 与 `feat/narrative-trim^{tree}` 哈希相同（`5bbaf6c`），确认合并未引入额外改动。**与前几轮不同：源码先合并并推送到 `origin/main`（`55c5c85..6af5017`）再构建发布，发布来源就是 `main` 的 HEAD，而不是未合并的特性分支。**
- **本轮只发布个人版。** 参赛版未构建、未上传、未切换；切换后重新读取 `https://cup.dyp02.vip/version.json`，实测仍为 `4.61.11 / contest:three-shores-v1:contest:09a59843ae00b449ef53a63c3bef59530d90c687`，`/healthz` 仍返回 `football-contest-ok`，参赛版 `current`/`previous` 软链保持 `v4.61.11-09a5984-20260925` / `v4.61.10-f0b2d63-local-80c7a776-20260915` 未变。参赛版不随本轮升级是刻意的：它仍停在存档 schema 25，升到 4.64.0 会变成 26，参赛版旧存档会被版本门禁拒绝，而参赛版按现有规则关闭手动导入，玩家无法自救。
- 个人版 `current`：`v4.64.0-6af5017-20261112`；`previous`：`v4.63.0-ba91c95-20261111`。实际切换 01:00:42。
- 本机 Node 22.22.2 / pnpm 10.34.5 构建，ICP 开启、audit 关闭：`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 取自 `git rev-parse HEAD`。产物身份 `personal:personal-v1:personal:6af5017f877c3cab05a55cba5b60bdf5c0c6e58a`，127 文件 / 273 模块；上传后在服务器端复算 SHA-256 与本地一致，再原子切换。旧 release 与旧哈希资源保留（releases 9 个、`shared/assets` 449 个）。
- 门禁全过：`typecheck`、`lint`、`changelog:check`、`docs:check`、`scripts:check`、`test`（168 文件 / 1,299 测试）、`editions:check`（`passed: true`，127 文件）、`budgets:check`（`passed: true`，`violations: []`）。
- **本轮 lint 需要额外的忽略项。** 在 `main` 根目录跑 `eslint .` 会连 `.worktrees/` 下的其他工作树一起扫描，报 66 个错，全部来自其他 worktree 的临时脚本（例如 `.worktrees/audit-50seasons/scripts/tmp-audit-50-seasons.ts`），不在本次源码内。加 `--ignore-pattern 'output/**' --ignore-pattern '.worktrees/**'` 后为 0 错。这是 main 根目录的既有现象，不是 4.64.0 引入的，也尚未在 eslint 配置里固化。
- 体积预算全部宽裕，**本轮没有调整任何预算**：entryJs gzip 62,091 / 66,000、initialJs gzip 155,459 / 160,000、css gzip 28,910 / 30,720、图片 deployed 1,278,877 / 2,400,000。PWA 预缓存条目维持 88（与 4.63.0 相同，上限 88），字节 1,976,513 < 2,150,000。
- `SAVE_SCHEMA_VERSION` 保持 26，未升版。4.63.0 存档可直接继续；新增的赛季开幕窗口是一个 `pre_season` 日历窗口，抽签与赛前瞩目在渲染时由 world 现算，`validateCalendarWindow` 只要求 `type` 为字符串，因此不需要迁移，老存档照开。该窗口不创建也不消费随机数，种子结果不变；护栏是 `season-opening.test.ts` 里对 `rngState` 前后相等的断言。
- 发布前资源记录：`/www/backups/football-deploy/20261112-010042-420511-activate-personal`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.64.0-6af5017-20261112/`（`mkdir -m 700`），只含 `personal.tar.gz`，不上传源码、凭据或数据库。本地证据：`output/tencent-release-20261112-v4640/`（包校验和、126 行逐文件 SHA-256 清单、线上比对下载物）。
- 发布后线上核验：`/healthz` 返回 `football-personal-ok`；`/version.json` 为 4.64.0 且 buildId 与构建身份一致；`index.html` 的 `last-modified` 为 2026-11-11 17:00:41 GMT，与切换时刻对应；`sw.js` 预缓存清单 88 项，与预算一致；HTTP→HTTPS 301、SPA 深链接 `/settings` 200、缺失资产 404、`.vite/manifest.json` 404 均通过；4.63.0 的旧哈希资源 `assets/award-scoring-B63Lrj12.js` 仍 200，支持尚未更新的旧页面与回滚。
- 产物一致性比对：把线上 `index.html` 及其引用的 25 个 JS/CSS/图标/manifest 资产逐个下载并复算 SHA-256，与本地 `dist/personal` **全部一致**（ok=25、mismatch=0、missing=0）；`index.html` 与 `sw.js` 本身也与本地逐字节相同。确认线上就是本次构建的产物，没有旧缓存或混包。
- **本轮未做浏览器试玩。** 作者于 2026-11-12 明确选择跳过生产包试玩直接发布。4.64.0 的开幕窗口此前只在开发服务器上做过桌面浏览器试玩（开幕面板、推进按钮、赛历图例、跨赛季跳转到下季开幕窗口、队名跳转），既不是生产构建包，也不是真机。触屏手感、PWA 离线更新行为、存档版本门禁拒绝路径仍只有单元测试、构建门禁与发布后 HTTP 检查背书。
- 同机其他站未受影响：`www.dyp02.vip`、`canghai.dyp02.vip`、`canghai-contest.dyp02.vip`、`cup.dyp02.vip` 均 200；history-war 两版 `current` 保持 `v1.29.48-6558166-20260927`；博客三容器与 `office-signal-relay-1` 仍 healthy。`alert.dyp02.vip` 根路径 404 是 relay 端点的既有行为，非本轮引入。
- 没有修改 Nginx 配置、DNS、证书、续签任务、博客、history-war、office-signal-relay 或 Vercel。发布脚本在切换前执行 `nginx -t` 并通过。发布后 Nginx master 仍为 PID 3479、启动时间 2026-10-01 11:24:50，远早于本次发布，可确认未重启。没有新增容器/端口、重载/重启服务或整机。发布后磁盘可用 22 GB。腾讯云仍为手动部署。

```text
personal.tar.gz  33cdf7376c10e32657fcae5e4066dbe03b0d1637d1e5c248929d3c27094852da
```

## 上次发布来源（4.63.0 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `ba91c95b9284d6fddd9628c1ecfaa12503ca03ab`。构建前后与发布前均确认工作区干净、提交未变；本节为切换完成后补写的运维记录，不是附加游戏源码。
- 本轮把两个特性分支合成一次发版：`feat/award-system-redesign`（评奖口径重做）与 `feat/match-live-mobile-animation`（手机竖屏直播），均以 `--no-ff` 并入 `release/v4.63.0` 后快进 `main`；交叉合并无冲突，零文件被两边同时改动。
- **本轮只发布个人版。** 参赛版未构建、未上传、未切换；个人版切换后重新读取 `https://cup.dyp02.vip/version.json`，实测仍为 `4.61.11 / contest:three-shores-v1:contest:09a59843ae00b449ef53a63c3bef59530d90c687`，`/healthz` 仍返回 `football-contest-ok`，参赛版 `current` 软链时间戳保持 2026-09-25 19:25 未变。
- 个人版 `current`：`v4.63.0-ba91c95-20261111`；`previous`：`v4.62.0-f0956e2-20261111`。实际切换 19:11:54。
- 本机 Node 22.22.2 / pnpm 10.34.5 构建，ICP 开启、audit 关闭：`PERSONAL_SITE_URL=https://football.dyp02.vip`、`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`、`VERCEL_GIT_COMMIT_SHA` 取自 `git rev-parse HEAD`。产物身份 `personal:personal-v1:personal:ba91c95b9284d6fddd9628c1ecfaa12503ca03ab`，127 文件 / 271 模块；上传后在服务器端复算 SHA-256 与本地一致，再原子切换。旧 release 与旧哈希资源保留。
- 门禁全过：`typecheck`、`lint`（需加 `--ignore-pattern 'output/**'`）、`changelog:check`、`docs:check`、`scripts:check`、`test --maxWorkers=1`（166 文件 / 1,259 测试）、`editions:check`（`passed: true`，127 文件）、`budgets:check`（`passed: true`，`violations: []`）。
- PWA 预缓存条目上限 87 → 88：评奖重做使 `src/engine/awards/award-scoring` 成为 season-end / season-awards / ballon-dor / award-buzz / player-stat-selectors 五方共享 chunk，不再被内联。字节预算未动（实测 1,957,575 < 2,150,000）；entryJs gzip 62,092 / 66,000、initialJs gzip 155,170 / 160,000、css gzip 28,718 / 30,720 均宽裕。
- `SAVE_SCHEMA_VERSION` 保持 26，未升版。4.62.0 存档可直接继续；新增的联赛进球计数是可选字段，旧档通过 `leagueGoalsOf` 回落到全赛事总数，已归档赛季不重算。
- 发布前资源记录：`/www/backups/football-deploy/20261111-191154-683548-activate-personal`（5 个文件）。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.63.0-ba91c95-20261111/`（`mkdir -m 700`），只含 `personal.tar.gz`，不上传源码、凭据或数据库。本地证据：`output/tencent-release-20261111-v4630/`。
- 发布后线上核验：`/healthz` 返回 `football-personal-ok`；`/version.json` 为 4.63.0 且 buildId 与构建身份一致；`index.html` 的 `last-modified` 为 2026-11-11 11:11:54 GMT，与切换时刻对应；新增共享 chunk `assets/award-scoring-B63Lrj12.js` HTTP 200（2,082 字节）；`sw.js` 预缓存清单 88 项，与预算一致，且与本地构建产物逐字节相同。
- 产物一致性比对：把 `index.html` 引用的 23 个 JS/CSS 资产逐个下载并复算 SHA-256，与本地 `dist/personal` **全部一致**，确认线上就是本次构建的产物，没有旧缓存或混包。
- **仍未做真机试玩。** 四视口 `verify:match` 门禁（390x844 / 430x932 / 375x667 / 320x568）与逐帧抓图提供的是浏览器证据，不是触摸手感；镜头推近观感、PWA 离线更新行为、存档版本门禁拒绝路径仍只有单元测试、构建门禁与发布后 HTTP 检查背书。
- 没有修改 Nginx 配置、DNS、证书、续签任务、博客、history-war、office-signal-relay 或 Vercel。发布脚本在切换前执行 `nginx -t` 并通过。没有新增容器/端口、重载/重启服务或整机。腾讯云仍为手动部署。

```text
personal.tar.gz  9f820521a53eb64afd67e46f782cc6eae0e4bd040698cf5ffda56a47e832c79f
```

## 上次发布来源（4.62.0 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `f0956e2cc96b862082741b664106abe3f1a7f825`。
- **该轮只发布个人版。** 参赛版未构建、未上传、未切换。
- 个人版 `current`：`v4.62.0-f0956e2-20261111`；`previous`：`v4.61.11-09a5984-20260925`。实际切换 15:44:15。
- 本机 Node 22.22.2 / pnpm 10.34.5 构建，ICP 开启、audit 关闭，`PERSONAL_SITE_URL=https://football.dyp02.vip`。产物身份 `personal:personal-v1:personal:f0956e2cc96b862082741b664106abe3f1a7f825`，126 文件；上传后在服务器端复算 SHA-256 与本地一致，再原子切换。旧 release 与旧哈希资源保留。
- 门禁全过：`changelog:check`、`docs:check`、`scripts:check`、`typecheck`、`test --maxWorkers=1`（164 文件 / 1,192 测试）、`editions:check`、`budgets:check`。`lint` 需加 `--ignore-pattern 'output/**'`：16 项 `no-explicit-any` 全部落在生成证据目录，不在源码内。
- PWA 预缓存条目上限 86 → 87：Ballon d'Or 需要规范的 `sortStandings`，使 `src/engine/standings` 成为 season-awards / season-manager / storage-limits 三方共享 chunk，不再被内联。字节预算未动（实测 1,949,209 < 2,150,000）。
- 发布前资源记录：`/www/backups/football-deploy/20261111-154415-927023-activate-personal`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.62.0-f0956e2-20261111/`，只含构建包与 `version.json`，不上传源码、凭据或数据库。本地证据：`output/tencent-release-20261111-v4620/`。
- 发布后线上核验：`/healthz` 返回 `football-personal-ok`；`/version.json` 为 4.62.0 且 buildId 与构建身份一致；`index.html`、主包 `assets/index-CrxB4DUP.js`、新增共享 chunk `assets/standings-DnU3pXyU.js` 均 HTTP 200；`sw.js` 预缓存清单 87 项，与预算一致。
- **未做浏览器试玩。** 作者于 2026-11-11 明确要求跳过上线前试玩直接发布，因此镜头推近观感、PWA 离线更新行为、存档版本门禁拒绝路径只有单元测试、构建门禁与发布后 HTTP 检查背书，没有人工会话或真机证据。
- 没有修改 Nginx 配置、DNS、证书、续签任务、博客、history-war、office-signal-relay 或 Vercel。没有新增容器/端口、重载/重启服务或整机。腾讯云仍为手动部署。

```text
personal.tar.gz  1d1ad7a191fe6cd5ef9c65728087a036e6c8b6f6099ef25d7604c6ec175203df
```

## 更早发布来源（4.61.11 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `09a59843ae00b449ef53a63c3bef59530d90c687`。构建前后、发布前及部署验收期间均确认工作区干净、提交未变；本节等运维记录随后补写，不是附加游戏源码。
- 两版 `current`：`v4.61.11-09a5984-20260925`；`previous`：`v4.61.10-f0b2d63-local-80c7a776-20260915`。个人版实际切换 19:25:49，参赛版 19:25:50。
- 本机 Node 22.22.2 / pnpm 10.34.5 串行构建，ICP 开启、audit 关闭。personal/personal-v1 与 contest/three-shores-v1 分别使用原 football/cup HTTPS origin。每包 125 文件上传后逐一验证 SHA-256，再原子切换；旧版本和两版独立的旧哈希资源均保留。
- 发布前资源记录：`/www/backups/football-deploy/20260925-192549-696340-activate-personal`、`20260925-192550-898644-activate-contest`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.61.11-09a5984-20260925/`，只包含两个构建包、产物身份清单和校验脚本，不上传源码、凭据或数据库。本地证据：`output/tencent-release-20260925-v46111/`；浏览器证据：`output/playwright/tencent-v46111/`。
- 没有修改游戏源码、Nginx、DNS、证书、续签、博客、history-war、office-signal-relay 或 Vercel。没有新增容器/端口、重载/重启服务或整机。腾讯云仍为手动部署；未更改或重新验收 Vercel 自动部署。

```text
personal.tar.gz  23e8906b067ef5e0ea4cf765791aa4975bd67115a70f0856897a79beb8b16971
contest.tar.gz   382d0ba53f3930915cf506f358bcab526420bb2c978449e9d3e139b597a66e96
```

## 上次发布来源（4.61.10 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；基线提交 `f0b2d63d8bb3b5d82a94d48d0a94b70af661475c` **加本地修改**。不是该提交的干净构建。修改清单包括 21 个已跟踪文件和 4 个未跟踪源码/测试脚本，均已保存补丁或文件副本；没有读取或打包凭据。
- 构建来源标识：`f0b2d63-local-80c7a776`；完整源码快照 SHA-256 为 `80c7a776bf255e7364e441c294cbb92be19f2f228b180acf4d792ca62d358f25`；tracked patch SHA 为 `35595bfc8f434a91b7b657aa9b6115fbcf2a2ef33bd4f3e1d425bf1912473ae1`。上传前和部署后均确认应用源码未变；本节等验收文档是在构建完成后补写，不属于已部署源码快照。
- 两版 `current`：`v4.61.10-f0b2d63-local-80c7a776-20260915`；`previous`：`v4.61.9-f0b2d63-20260914-brand`。个人版实际切换 11:23:58，参赛版 11:24:00。
- 本机 Node 22.22.2 / pnpm 10.34.5 串行构建；ICP 开启、audit 关闭，各自 HTTPS origin、edition/preset 正确。125 文件/包全部验哈希后原子切换，旧 release 和旧哈希资源保留。
- 发布前资源记录：`/www/backups/football-deploy/20260915-112358-757668-activate-personal`、`20260915-112400-515499-activate-contest`。
- 私有上传目录：`/www/server/football-deploy/incoming/v4.61.10-f0b2d63-local-80c7a776-20260915/`，包含两版产物、来源清单和 `source-snapshot.tar.gz`（源码补丁及未跟踪文件，不通过网站提供）。本地证据：`output/tencent-honors-release-20260915-v46110/`；浏览器证据：`output/playwright/tencent-honors-v46110/`。
- 没有修改应用代码、Nginx、DNS、证书、续签、博客、history-war 或 Vercel，没有新增容器/端口、重载/重启服务或重启整机。腾讯云保持手动更新；用户后续自行提交，Vercel 仍按其原有自动部署配置工作，本轮未另行验收 Vercel。

```text
personal.tar.gz       1a3525f5e08e0577bba3c0b91e4c424ae0b2eb05a69d4cb31e2df38f7a355868
contest.tar.gz        c20b974b20ffdaf6113efd952965efeba3d765df0a7bd0ad90090daa2a629a62
source-snapshot.tar.gz 5d0aa2f6233abae61189a541bc8f539ee719f4e93d510480456b5e473561005b
```

## 上次发布来源（4.61.9 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `f0b2d63d8bb3b5d82a94d48d0a94b70af661475c`。从干净工作区构建，没有附加源码补丁；本次 review/deploy 没有执行 Git commit/push。
- 当次两版 release：`v4.61.9-f0b2d63-20260914-brand`；当时 `previous` 均为 `v4.61.8-7cd7109-20260914-icp`。编号中的 20260914 是准备日期，实际切换在次日 00:00:23。
- 本机 Node 22.22.2 / pnpm 10.34.5 串行构建，`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`，各版使用现有 football/cup HTTPS origin、edition、preset。包和每个文件均验证 SHA-256，原子切换 current；没有覆盖旧 release。
- 发布前资源记录：`/www/backups/football-deploy/20260915-000023-014322-activate-personal`、`20260915-000023-639592-activate-contest`。
- 上传目录：`/www/server/football-deploy/incoming/v4.61.9-f0b2d63-20260914-brand/`。本地构建/发布/HTTP/服务器前后记录：`output/tencent-brand-release-20260914-v4619/`；浏览器证据：`output/playwright/tencent-brand-v4619/`。
- 未改 Nginx 配置、DNS、证书、续签、博客、history-war 或 Vercel，没有重载或重启服务。腾讯云仍需手动更新，Vercel 保持原有自动部署配置；本轮未操作 Vercel，也未另行验收其最新状态。

```text
personal.tar.gz  7b4be81326f167ab798b1b95084e1969c45fe1dff850032c51ba59534e1d429a
contest.tar.gz   4d68b268b84c85293841b2d6fbec7cd2396abf4762d4dca831b470fd7fbd4113
```

## 上次发布来源（4.61.8 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；分支 `main`；完整提交 `7cd71097852dcdebaeedafce77cddf440b2b532c`。从干净工作区构建，原域名适配和 ICP 功能均已包含在提交内，没有附加源码补丁。
- 当次两版 release：`v4.61.8-7cd7109-20260914-icp`；当时的 `previous` 均指向下节归档的 4.61.7 原 release。
- 使用 Node 22.22.2、pnpm 10.34.5 在本机串行构建，`ENABLE_ICP_FILING=true`、`VITE_ENABLE_AUDIT=false`；两个站点各自的 origin、edition、preset 已核对。
- 上传后校验归档 SHA、版本及构建清单，再使用现有脚本原子切换。未改 Nginx、DNS、证书、续签任务、博客、history-war 或 Vercel；没有新增服务、监听端口或服务重启。
- 发布前资源记录：`/www/backups/football-deploy/20260914-221421-929942-activate-personal`、`20260914-221422-600936-activate-contest`。
- 本地产物、文件哈希和检查记录：`output/tencent-icp-release-20260914-v4618/`；服务器上传目录：`/www/server/football-deploy/incoming/20260914-v4618-icp/`。包与旧资源均保留。

```text
personal.tar.gz  c37678adf413ec009b512ab779ad1f74da508005753c7febc502332042122506
contest.tar.gz   e0904373e539c46b5c646ac0904a4dfc739f4f32b890c8aee315e88c988ce055
```

腾讯云仍是**手动构建、校验、上传、切换**；两个 Vercel 项目保持已有的 main 自动部署，推送不会自动更新腾讯云。4.64.0 与 4.65.0 两轮都是先把源码合并并推送到 `origin/main`，再从 `main` 的 HEAD 构建发布；前几轮记录的“本次未修改应用代码，也没有 commit/push”只适用于它们各自那一轮。

## 首次发布来源（4.61.7 归档）

- 仓库：`git@github.com:KurtDubain/football-universe.git`；来源分支 `main`。
- 基线：`4271635371595294c2f32ed98c92213eef9e1f4d`，加当时尚未提交的构建域名补丁；**不是未经修改的 Git 提交构建**。该补丁后来已提交，不是当前版本的额外变更。
- 补丁只修改 `scripts/build-target.ts`、`scripts/edition-plugin.ts`、`src/edition/edition.test.ts`，支持个人站自定义 HTTPS origin，默认 Vercel 行为不变。未改游戏规则、数据、存档或素材。
- 补丁 SHA-256：`92e86c85a80bf3a492928dc53b39749a1e99ea24a53260dcf7e0add662adc4f4`。
- 两版首次 release（仍保留归档）：`v4.61.7-4271635-local-92e86c85-20260914`。
- buildId 分别以 `personal:personal-v1:personal:` / `contest:three-shores-v1:contest:` 开头，尾部为 `4271635371595294c2f32ed98c92213eef9e1f4d-local-92e86c85a80b`。

首次部署没有 commit/push，而是使用保留补丁的本地产物；不能将这条历史记录理解为当前源码仍未提交。

本地完整证据在 `output/tencent-deploy-2026-09-14/`。服务器上传包和补丁在 `/www/server/football-deploy/incoming/20260914/`。两包 SHA-256：

```text
personal.tar.gz  46d4b0eeefc16c84d4aaebcc39bafc617627a604dfdf9f4e8721e7542d08f145
contest.tar.gz   e1132b8bf0152fbd420ca550ad3298e2b826f80383e157a37fa5323046502dc2
```

## 以后怎么更新

### ICP 备案展示（4.61.8 已上线）

仅在腾讯云两版构建时增加 `ENABLE_ICP_FILING=true`。默认未设置或 `false` 不显示任何备案元素，Vercel 不需要新增变量。开启时校验版别对应的 HTTPS origin，个人必须为 `https://football.dyp02.vip`，参赛必须为 `https://cup.dyp02.vip`；其它地址报错，不能用此开关切换版别。

```sh
export PERSONAL_SITE_URL=https://football.dyp02.vip
export CONTEST_SITE_URL=https://cup.dyp02.vip
export ENABLE_ICP_FILING=true
export VITE_ENABLE_AUDIT=false
APP_EDITION=personal APP_PRESET_ID=personal-v1 pnpm build:personal
BUILD_TARGET=personal pnpm editions:check
BUILD_TARGET=personal pnpm budgets:check
APP_EDITION=contest APP_PRESET_ID=three-shores-v1 pnpm build:contest
BUILD_TARGET=contest pnpm editions:check
BUILD_TARGET=contest pnpm budgets:check
```

共用组件只显示 `冀ICP备2023028175号-1`，链接至 `https://beian.miit.gov.cn/`，位于欢迎页与存档首页的正常滚动内容底部。构建清单 `enableIcpFiling` 可核对是否开启。未改存档和模拟逻辑；备案状态由作者核实，不附加认证或合规承诺。

本地启动两版生产预览（4186/4185）后，运行 `pnpm exec tsx scripts/verify-icp-filing.ts`；默认关闭包用 `EXPECT_ICP=false pnpm exec tsx scripts/verify-icp-filing.ts`。检查两版三个视口的链接、样式、恢复存档、遮挡和横向溢出，并保存截图到 `output/playwright/icp-enabled` 或 `icp-disabled`。本次开启包已另外完成公网 HTTPS 的相同 12 状态检查，证据在 `output/playwright/tencent-icp-v4618/online/`。

下次更新应从已包含域名适配和 ICP 功能的确认提交构建；不要从旧 main 重建，也不要把脏工作区冒充某个提交。以下供下次更新使用，本次没有执行任何 Git 发布。

在本机项目目录，用 Node 22、pnpm 10，串行构建两版；失败就停止：

```sh
(
  set -eu
  if [ -n "$(git status --porcelain --untracked-files=normal)" ]; then
    echo '请先检查并提交待发布源码，保留真实构建身份。'
    exit 1
  fi
  export PERSONAL_SITE_URL=https://football.dyp02.vip
  export CONTEST_SITE_URL=https://cup.dyp02.vip
  export ENABLE_ICP_FILING=true
  export VITE_ENABLE_AUDIT=false
  export VERCEL_GIT_COMMIT_SHA="$(git rev-parse HEAD)"
  pnpm install --frozen-lockfile
  pnpm typecheck
  pnpm lint
  pnpm test
  APP_EDITION=personal APP_PRESET_ID=personal-v1 pnpm build:personal
  BUILD_TARGET=personal pnpm editions:check
  BUILD_TARGET=personal pnpm budgets:check
  APP_EDITION=contest APP_PRESET_ID=three-shores-v1 pnpm build:contest
  BUILD_TARGET=contest pnpm editions:check
  BUILD_TARGET=contest pnpm budgets:check
  football_out="$(mktemp -d /tmp/football-release.XXXXXX)"
  COPYFILE_DISABLE=1 tar -czf "$football_out/personal.tar.gz" -C dist/personal .
  COPYFILE_DISABLE=1 tar -czf "$football_out/contest.tar.gz" -C dist/contest .
  shasum -a 256 "$football_out/personal.tar.gz" "$football_out/contest.tar.gz"
  echo "$football_out"
)
```

还需用两版生产包做浏览器试玩后再上传。选择一个从未用过的发布编号，例如 `v版本-提交短号-日期时间`；以下大写占位符须替换，不能原样执行：

```sh
ssh -i /Users/mutu/.ssh/personal_space_deploy_ed25519 root@82.156.137.232 'mkdir -m 700 /www/server/football-deploy/incoming/RELEASE_ID'
scp -i /Users/mutu/.ssh/personal_space_deploy_ed25519 LOCAL_PACKAGE_DIR/personal.tar.gz LOCAL_PACKAGE_DIR/contest.tar.gz root@82.156.137.232:/www/server/football-deploy/incoming/RELEASE_ID/
```

在服务器上逐版发布，每版后检查网页、版别和资源：

```sh
python3 /www/server/football-deploy/bin/manage-static.py publish personal RELEASE_ID /www/server/football-deploy/incoming/RELEASE_ID/personal.tar.gz PERSONAL_SHA256
curl --fail https://football.dyp02.vip/healthz
curl --fail https://football.dyp02.vip/version.json
python3 /www/server/football-deploy/bin/manage-static.py publish contest RELEASE_ID /www/server/football-deploy/incoming/RELEASE_ID/contest.tar.gz CONTEST_SHA256
curl --fail https://cup.dyp02.vip/healthz
curl --fail https://cup.dyp02.vip/version.json
```

脚本检查归档 SHA、解压路径、版别、preset、域名、正式包无审计入口和哈希资源冲突，记录资源状态后原子切换 current。普通更新不改 Nginx 配置，不需要重启服务。发布后检查失败时，执行下节回滚；脚本不会凭 HTTP 健康结果自动回滚。

## 怎么回滚

当前个人版为 4.76.0，上一版为 4.73.0。把个人版回滚到上一版的命令如下，在服务器执行。

**回滚到 4.73.0 不触发存档版本门禁**：4.76.0 与 4.73.0 同为 `SAVE_SCHEMA_VERSION` 26，4.74.0 至 4.76.0 没有新增或改名单制存档字段，4.73.0 的存档可以继续用。回滚的真实代价是三个版本的界面与交互改动全部退回：换页重新重置页面状态（焦点掉回 `body`、滚动清零、十九个页面自留的筛选与展开状态被清空）、浮层只剩移动抽屉有焦点陷阱、桌面端浮动推进按钮重新压住联赛表第 8、9 行、积分榜「形势」列重新显示模拟从未产出的安全/危险百分比、球员中心在达标球员不足五人时重新隐藏整张表、新闻条目的十四种颜色与三处玻璃拟态回来、8–11 px 辅助文字重新出现。焦点环会重新被 12 处 `focus:outline-none` 压掉，桌面端按压反馈消失，赛季进度条回到 `transition: width`。**种子口径不变**：4.74.0 至 4.76.0 不消耗模拟随机数，所以 4.76.0 下开的新档回到 4.73.0 后仍然复现同一个世界。**本轮没有做回滚演练，也没有实测跨版本回滚后的存档表现。** 参赛版本轮未变更，无需回滚。

```sh
python3 /www/server/football-deploy/bin/manage-static.py rollback personal v4.73.0-3ef5bb9-20261117
curl --fail https://football.dyp02.vip/version.json
```


**回滚到 4.67.0 不触发存档版本门禁**：4.73.0 与 4.67.0 同为 `SAVE_SCHEMA_VERSION` 26，本轮没有新增或改名单制存档字段，4.67.0 的存档可以继续用。回滚的真实代价是六个版本的演出层回退：直播会退回 4.67.0 的样子——门将扑救不再有专门的呈现、紧张感与危险度重新混在一起、观众和 tifo 不再动（4.68.0）；仪式层、语义色板、四层助威声、联赛垫乐、红黄牌与换人的转播镜头一并消失（4.69.0）；无球时段重新被整段跳过、传球高度重新变成距离的阶跃函数（4.70.0）；进球重新变成两脚传球加一秒足球、射门前重新干等约 2.6 秒（4.71.0）；球员重新瞬移、速度回到 23.9 米/秒巡航的假区间、射门球速回到 111 米/秒（4.72.0）；射手不再跑进禁区、球重新从没人站的地方打出去、远射重新变多、长传重新以 82 米/秒飞过球场（4.73.0）。**另外引擎侧那条修复也会一并消失**：精英互换重新只写转入腿，世界校验器会重新报 `transfer_latest_squad_mismatch`（3 种子 × 25 赛季实测 16 个赛季告警），转出球员的生涯线、俱乐部故事与转会页会重新丢掉这笔交易。**种子口径不变**：4.68.0 至 4.73.0 不消耗模拟随机数，所以 4.73.0 下开的新档回到 4.67.0 后仍然复现同一个世界。**本轮没有做回滚演练，也没有实测跨版本回滚后的存档表现。** 参赛版本轮未变更，无需回滚。

```sh
python3 /www/server/football-deploy/bin/manage-static.py rollback personal v4.67.0-18c3e76-20261117
curl --fail https://football.dyp02.vip/version.json
```

再退一步到 4.65.0 同样是 schema 26，不触发版本门禁。代价是 4.66.0 重做后的球员中心分组与八个榜、奖项榜、编年史里的球员奖项、超级杯两回合比分展示、扩容后的名字池，以及直播镜头的取景钳位一并消失。

```sh
python3 /www/server/football-deploy/bin/manage-static.py rollback personal v4.65.0-a26dae8-20261112
curl --fail https://football.dyp02.vip/version.json
```

再退一步到 4.64.0 同样是 schema 26，不触发版本门禁。代价是 4.65.0 的派生 OVR、球员影响加权、按当前能力定价的身价标尺与三条故事线的新裁决口径一并消失。

```sh
python3 /www/server/football-deploy/bin/manage-static.py rollback personal v4.64.0-6af5017-20261112
curl --fail https://football.dyp02.vip/version.json
```

再退一步到 4.63.0 同样是 schema 26，不触发版本门禁。4.64.0 的赛季开幕窗口是 `pre_season` 日历窗口，抽签与赛前瞩目渲染时现算，不写存档；`validateCalendarWindow` 只要求 `type` 为字符串，所以 4.63.0 读取 4.64.0 存档时会把该窗口当成未知类型的空窗口跳过。代价是 4.64.0 的赛季开幕窗口与叙事减法一并消失。

```sh
python3 /www/server/football-deploy/bin/manage-static.py rollback personal v4.63.0-ba91c95-20261111
curl --fail https://football.dyp02.vip/version.json
```

再退到 4.61.11，**那一步会把 `SAVE_SCHEMA_VERSION` 从 26 降回 25**：4.62.0 及之后写出的存档在 4.61.11 下会被版本门禁拒绝，回滚前需确认线上没有依赖新档的玩家。

```sh
python3 /www/server/football-deploy/bin/manage-static.py rollback personal v4.61.11-09a5984-20260925
curl --fail https://football.dyp02.vip/version.json
```
```

首次 4.61.7 部署时已分别发布同产物演练副本，再回滚原 release，检查前后健康和版别均通过；4.61.11、4.62.0、4.63.0、4.64.0 与 4.65.0 五次发布都没有为演练把线上版本降回旧版。这验证了服务端发布/回滚机制，不是跨游戏版本存档降级测试。已打开的 PWA 可能仍持有旧页面，需在游戏内检查更新；回滚操作本身不会删除玩家浏览器存档。

## HTTPS 与自动续签

以下是 2026-09-25 复核的实际线上证书到期时间，均为北京时间；本轮未重新签发或修改续签任务：

| 域名 | 到期时间 | 续签任务 |
| --- | --- | --- |
| www.dyp02.vip | 2026-12-13 19:00:55 | 保留原宝塔每日 03:49 任务 |
| football.dyp02.vip | 2026-12-13 19:06:48 | 新增每日 04:17 检查 |
| cup.dyp02.vip | 2026-12-13 19:07:12 | 同上 |

博客原自动续签确实存在，但验证文件写入目录与代理路由不一致，先前已失败两次。首次部署时先备份并通过 nginx -t，再加专用 HTTP 验证 location，指向原 `/www/wwwroot/html/dist`；没有改博客代理或内容。随后用宝塔现有 ACME 客户端完成续签并验证线上证书。4.61.8 部署只复核公开证书到期时间，未重新签发或修改配置。

两个游戏站各自签发证书，保存于 `/www/server/panel/vhost/cert/对应域名/`。不依赖它们是否出现在宝塔“网站”列表中：`/etc/cron.d/football-cert-renew` 每日运行独立脚本，30 天内尝试续签，只处理两个游戏域名；仍复用已安装的宝塔 ACME 客户端。任务使用 flock 防重入，日志为 `/www/server/football-deploy/logs/cert-renew.log`。自动续签不是永不失败的保证；更换 DNS、验证路由或升级宝塔后需复验。

每轮任务会比较磁盘公开证书与本机 443 对应 SNI 实际加载的证书，发现不一致才通过 nginx -t 后 reload，并检查是否真正生效。这样上次重载失败或宝塔其他任务更新证书后，下次仍会重试加载，不会仅因“这次没有新签发”而跳过。7 项本地 mock 测试覆盖配置检查失败、重载失败、外部续签、假成功和下轮恢复；服务器已运行到期检查及实际指纹一致性检查。尚未人为损坏生产证书或等待未来真实续期。

手动检查续签（未到期时跳过签发），以及查看公开证书信息：

```sh
/usr/bin/flock -n /www/server/football-deploy/renew.lock /www/server/football-deploy/bin/renew-game-certs.sh
openssl s_client -connect football.dyp02.vip:443 -servername football.dyp02.vip < /dev/null 2>/dev/null | openssl x509 -noout -subject -dates
openssl s_client -connect cup.dyp02.vip:443 -servername cup.dyp02.vip < /dev/null 2>/dev/null | openssl x509 -noout -subject -dates
```

如需修改 Nginx，先另存配置备份、记录 docker ps / ss -lntp / df -h / free -h，并执行 `/www/server/nginx/sbin/nginx -t`；修改后再次测试通过才允许 `nginx -s reload`。不要重启整机，不要直接覆盖博客配置，也不要打印或复制私钥、Token、数据库密码或 .env。

## 版本验收（4.61.11 归档）

> 4.64.0、4.63.0 与 4.62.0 都没有重跑本节这种完整浏览器验收。三轮的发布后核验分别写在上面对应的发布来源小节内，覆盖范围只有构建门禁、发布后 HTTP 核验与产物一致性比对；4.61.11 是最后一次做完整多视口浏览器流程和真实 PWA 升级验证的版本。

- 完整 161 文件 / 1,110 项测试通过（`pnpm test --maxWorkers=1`，未调整超时或产品断言）。冻结依赖安装、类型检查、维护源码 lint（排除 `output/**` 生成证据）、docs/scripts/changelog 检查通过。
- 两版正式构建、版别扫描和原有预算通过。initial JS gzip 个人 155,239 B、参赛 154,820 B，均低于 160,000 B；PWA 预缓存 86 / 84 项，1,948,073 / 1,932,140 B。
- 本地和真实公网 HTTPS 各完成两版 × 1280/390/320 的六组正常 UI 流程，推进至 S2，覆盖判断、直播、战报、档案图片、转会、深链接、导出、刷新、离线和参赛隔离；错误/警告及横向溢出为 0。本地 ICP 12 状态检查通过。Web Game 客户端另完成参赛开局，两张截图均已生成，并目视复核代表截图。公网报告：`output/playwright/tencent-v46111/online-editions/report.json`。
- 实际发布时保留两版真实 HTTPS 的 4.61.10 页面及已激活 Service Worker，通过普通导航和设置内检查更新到 4.61.11。两个隔离 QA 存档的升级前、升级后、刷新后、离线重开后 SHA-256 均完全相同；应用错误/警告及请求失败为 0。没有清缓存、注销 SW 或访问真实用户存档。证据：`output/playwright/tencent-v46111/upgrade/report.json`。
- HTTP→HTTPS、严格 TLS、每版 124 个公开文件 SHA-256、SPA 刷新、缓存/MIME、缺失/隐藏资源 404 和参赛个人编辑器资源隔离通过；两版 `/healthz`、博客及 history-war 两站均为 200。每版额外核对 81 个仅旧包含有的哈希资源，仍可访问且内容未变，支持尚未更新的旧页面。
- 发布前后所有 Nginx/vhost 配置哈希、发布脚本、Nginx PID/启动时间、监听地址及所属进程、容器健康和端口、其他项目 current 指向均一致，包含 `office-signal-relay-1` 的 8081。Nginx/crond 仍 active/enabled；没有通过重启服务或整机做恢复测试。
- 已知非阻断尾项：参赛设置页更新日志首项仍为 4.61.10；实际应用版本、构建身份和检查更新均为 4.61.11。这次仅发布作者代码，不代改更新日志。
- Web Game / Playwright 用于隔离浏览器操作和截图复核。手机检查为桌面 Chromium 视口模拟，不是实体 iPhone/Android 或全国网络认证；未重跑完整性能 smoke、跨版本存档降级或改参赛材料。旧页面请使用设置内检查更新，不要清除站点数据。

## 上次版本验收（4.61.10 归档）

- 两路只读 review 未发现阻断问题。低级别联赛冠军升班后的球队奖杯、教练奖杯和退休归档已修复；旧档依据保留记录幂等补齐，历史教练证据不足或冲突时不猜测归属。分享图旧网址和“待审阅”已移除；内部人工内容审阅仍待作者确认，不宣称获得授权。
- 首轮全量 157 文件 / 1,084 测试及 typecheck/lint/docs/scripts/changelog 通过。独立基线 `f0b2d63` 与当前源码以种子 20260709 运行五季：20 个模拟/状态字段、100 项逐季比较全部相同，包含 RNG；未修改阈值或模拟代码。
- 两版正式构建、版别扫描、冻结预算通过。initial JS gzip 个人 159,994 B / 160,000 B，参赛 159,557 B；个人仅余 6 B，后续不同提交身份重新构建必须重新检查，不得放宽预算。PWA 预缓存 86 / 84 项。
- 本地和公网各完成两版 × 1280/390/320 的六组正常 UI 流程至 S2，覆盖判断、直播、战报、档案图片、转会、深链、刷新、离线和参赛隔离；应用错误/警告及横向溢出均为 0。备案另做本地 12 状态检查通过。标准 Web Game 客户端首次欢迎按钮等待稳定超时，原样重跑成功并检查了打开后的截图。
- 本地及真实参赛 HTTPS 专项验证新档晨光 S1 乙冠升班、教练履历，以及 S5 旧档晨光 S1/S3 两冠；旧档共有 8 个缺失球队奖杯补回，不更改比赛/经营/随机状态，重复加载不重复计数。已目视复核公网奖杯柜、历史记录和教练履历截图。
- 真实 HTTPS 两版另用自己的旧 QA 档验证：页面与导出均为修复后的数据，离线刷新可正常查看；正常推进一个窗口后，直接读取浏览器存储确认球队/教练奖杯已写回，刷新及再次导出完全一致。错误/警告为 0，证据在 `persistence-online-verified/`。读取时修复先用于内存，下一次正常保存才写回，是既有存储时序，不需要清除玩家存档。
- 原跨发布 PWA 探针在两版旧页面/SW 已激活后保留到实际部署，个人新页面已到 4.61.10，但错误地要求“加载即写回 raw localStorage”导致断言失败；后续断言未执行，不记为完整跨版通过。若干探针设置失败（SW 激活等待、浏览器回调序列化/调用、补验脚本误解码明文 JSON）均保留记录；只修测试调用，没有改应用、手动补写荣誉或回滚生产来制造通过。上述公网正常操作持久化是独立补验，不冒称原探针重新成功。
- HTTP→HTTPS、严格 TLS、每版 124 个公开文件逐一 SHA-256、SPA 刷新、缓存/MIME、缺失/私有资源 404 和参赛个人编辑器资源阻断通过；博客及 history-war 两站 HTTPS 200。`.vite/manifest.json` 按配置不公开。
- Nginx/vhost 配置、运维脚本、Nginx 进程、监听端口、博客容器和 history-war release 指向前后一致；公开证书的域名、可信状态及到期时间一致，未做证书文件字节比较。Nginx/crond active 且开机启用，发布后磁盘可用约 21 GB、可用内存约 1.1 GB。没有中断现有服务。
- Web Game / Playwright 技能用于隔离浏览器测试与截图复核，没有访问真实用户存档或开放正式包审计入口。未做实体手机/全国网络测试、整机重启恢复、跨版本存档降级、完整性能 smoke 或材料重新制作。提交前建议手机流量冷启动参赛链接；旧页面使用设置内检查更新，不要清除站点数据。

## 上次版本验收（4.61.9 归档）

- 两路独立只读 review 未发现本次更名引入的阻断问题；存档键、schema、edition/preset、PWA id/缓存身份和模拟逻辑未改。156 个测试文件 / 1,069 项测试、typecheck/lint/docs/scripts/changelog、两版正式构建/产物扫描/冻结预算均通过，预缓存仍为 86 / 84 项。
- 本地和公网分别完成两版 × 1280/390/320 三视口的 6 组正常 UI 流程：开局、判断、直播、战报、S1 档案/图片下载、转会、S2、深链接、设置、版别隔离、刷新和离线；应用错误/警告及横向溢出均为 0。新截图、图标及档案导出已目视复核。备案另做本地 12 状态检查通过。
- 公网 HTTP→HTTPS、严格证书校验、每版 124 个公开文件 SHA-256、SPA 刷新、缓存/MIME、缺失与隐藏资源 404、参赛个人编辑器资源阻断、博客及 history-war 两站 HTTP 200：通过。归档各含 125 文件，额外一份 `.vite/manifest.json` 不公开提供。
- 实际发布期间保留的个人版 4.61.8 页面正常更新到 4.61.9，前后及离线存档 SHA 完全相同。参赛页面已更新到 4.61.9/f0b2d63、无错误/请求失败，但原脚本用全页面出现远端版本号作为切版信号，第二次点击遇到刷新，等待“已是最新版”超时。失败记录保留；该轮参赛哈希/离线断言未执行，不能算作完整通过。
- 补验没有改应用、放宽断言或回滚生产：用两版实际新旧发布包在隔离本地 HTTP 环境重放，等待新文档标题和本地构建再检查，两版升级前后/离线存档 SHA 均一致。另在真实 HTTPS 两站加载自己的 v4.61.7 QA 旧档，检查最新版、刷新/离线原样保留，并离线推进 S2 窗口 0→1。报告分别在 `replay-upgrade/`、`online-old-saves/`；不把本地重放冒称真实公网重新切版。
- 主 Nginx 和所有 vhost 配置 SHA、Nginx PID/启动时间、博客容器状态、history-war release 指向和公开证书均与发布前一致；Nginx/crond active 且开机启用。没有服务重启、整机重启、生产回滚演练或完整性能 smoke。
- 本轮只更新发布记录，没有修改应用源码、旧素材或用户存档。首次本地参赛 preview 因调用时漏传 CONTEST_SITE_URL 未启动，标准客户端随即连接失败；补上启动参数后原样重跑通过。这是验收环境调用错误，不是构建/游戏故障。
- 仍保留的既有问题：个人分享图旧网址、参赛分享图“待审阅”；之前已确认的低级别冠军升班后奖杯归档问题也不在本次更名修复范围。参赛材料需另行使用新名称导出。本轮不是实体手机或全国网络测试，提交前建议手机流量冷启动；看到旧名称时用设置内检查更新，不要清除站点数据。

## 上次版本验收（4.61.8 归档）

- 本地 3 个测试文件 / 11 项测试、typecheck、lint、docs、scripts，以及两版构建、产物扫描和冻结预算通过。两版按正常 UI 开局并结算 16 场结果，刷新后保留第 2 轮；参赛导入和编辑器仍隔离。
- 公网 HTTP 跳转 HTTPS、每版 124 个公开文件逐一 SHA-256、SPA 深链接刷新、静态文件 MIME/缓存、丢失资源与隐藏文件 404、参赛站个人编辑器资源 404：通过。完整结果见 `output/tencent-icp-release-20260914-v4618/http-online-report.json`。
- 首次 HTTP 批量检查在个人站 `/settings` 的 HTTP 请求上超时；失败报告另存为 `http-online-first-attempt.json`。随后同路径直连 curl 返回 301，HTTPS 返回 200；未改代码、超时阈值或断言的整轮重跑通过。此单次超时原因未确定，不应据此保证所有网络均稳定。
- 两版 320×568 / 390×844 / 1280×720 的欢迎页与刷新存档首页共 12 状态通过，全部页脚截图已目视复核：备案号完整、12px 常规字重、普通滚动排布，无新增横向溢出或操作遮挡。分别实点备案链接，新开工信部页面，原游戏页保留。
- 发布前保留的真实 4.61.7 页面和已激活 Service Worker，发布后通过应用正常更新路径进入 4.61.8。两版升级前后及离线刷新后的整段存档 SHA-256 完全相同；未清缓存、注销 SW 或修改存档。应用控制台错误/警告及浏览器请求失败均为 0。浏览器报告、截图见 `output/playwright/tencent-icp-v4618/online/`。
- 主 Nginx、博客和两个足球 vhost 的配置 SHA 与发布前完全一致，`nginx -t` 通过；没有重载或重启服务。原博客三个容器仍健康且持续运行 2 个月；history-war 两个 current 指向保持不变，其两站及博客均返回 HTTPS 200。Nginx/crond 仍 active、开机启用；磁盘剩余约 22 GB，可用内存约 1.1 GB。
- Web Game 和 Playwright 技能用于独立浏览器操作、真实更新流程及截图复核，没有修改正式包以开放审计入口。这是桌面 Chromium 的视口模拟，不是实体手机或全国运营商测试；建议提交前再用手机流量打开参赛链接。
- 本轮没有重跑完整长赛季/性能 smoke、跨版本存档降级或整机重启测试，也没有改参赛素材。已打开旧页面可在设置中检查更新，**不要为了显示备案号清除浏览器站点数据**。

## 首次部署验收与持续边界（4.61.7 归档）

- HTTP 转 HTTPS、严格 HTTPS、各版 124 个公开静态文件逐个 SHA-256、资源 MIME/缓存、SPA片段刷新、丢失资源 404、隐藏文件阻断、参赛站个人编辑器资源 404：通过。
- 两版各 1280×720 / 390×844，真实 HTTPS 玩到 S2，覆盖判断、直播、战报、档案、转会、导出、刷新、深链、离线、更新、参赛隔离；应用 error/warning 与横向溢出均为 0。另验证参赛移动视口断网后实际推进一轮生成战报。Playwright/web-game 技能用于实际操作与截图复核，没有打开正式包审计后门。
- 同产物发布/回滚、Nginx 平滑重载后健康检查：通过；Nginx/crond 已启用开机启动。**未停止 Nginx 或重启服务器做断电恢复测试**，以免中断博客。
- 博客仍返回 HTTPS 200，原三个容器持续健康、未重启。没有修改数据库或 `/www/wwwroot/personal-space`。最终磁盘剩余约 22 GB、可用内存约 1.1 GB。
- 首轮出现过市场页按钮、参赛首页各一次 30 秒超时，另一次 HTTP 批量探测超时；失败记录保留，未改游戏或放宽断言的后续检查通过，原因尚未确定。不是全国运营商测试，也不是实体手机或独立确认关闭 VPN 的网络认证；提交前仍建议手机流量冷启动试玩。
- 新域名不会自动取得旧 Vercel 存档；个人版可手动导出/导入，参赛版仍按现有规则关闭手动导入。没有清除旧站存档。
- 个人分享图片内仍有旧网址，参赛分享图“待审阅”和稳定旧 ID 的既有内容审阅边界未在此轮更改。部署成功不等于素材/内容审阅已完成；本次也没有重新制作参赛材料或改其中的旧链接。
- 本轮针对性测试/类型/代码规范/构建扫描/预算通过；未重跑整套性能 smoke，既有性能待办仍保留。[CentOS 7 已结束维护](https://www.centos.org/centos-linux/)，系统迁移应单独安排，不在参赛上线时顺手升级服务器。
