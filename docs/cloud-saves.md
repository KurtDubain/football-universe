# 云存档文件柜

一个只存文件的柜子：把当前存档的 JSON 收下来，需要时原样取回。传输可以走 gzip，落盘和取回的始终是同一份 JSON。

**它不是账号系统，也不会自动同步。** 上传和下载都要手动点；没有登录、没有多用户、没有冲突合并、没有存档分支。游戏本身仍然完全在浏览器里跑，离线可玩，不连这个柜子也照样能玩。

## 为什么是这样

设置页早就有「导出存档」和「导入存档」。云存档只是把这两件事接到一个服务器路径上，让换设备、存多份、回头玩某个赛季都不必再手动搬文件。

存档内容**原样上传、原样取回**，服务端不解析也不改写。gzip 只是传输层的编码：上传时请求体可以是压缩后的字节，下载时服务端可以直接发落盘的那份 gzip，浏览器自动解开；校验、落盘、列表里显示的大小都按解压后的原文算。结构校验仍然由前端的存档闸门（`importCurrentSave` → `parseCurrentSave`）负责，所以版本不对的云端存档会被原样拒绝，而不是被悄悄写进本机。

## 代码在哪

| 位置 | 作用 |
| --- | --- |
| `server/cloud-saves.mjs` | 服务端，零依赖 Node 16+ 即可运行 |
| `src/services/cloud-saves.ts` | 浏览器客户端：配置、列表、上传、下载、删除、进度与取消 |
| `src/components/CloudSavePanel.tsx` | 设置页「云存档」面板 |
| `src/services/cloud-saves.test.ts` | 客户端单测（16 项） |

面板只在个人版出现（`ALLOW_CUSTOM_CONTENT`），因为参赛版本来就不支持手动导入。

## 接口

所有接口都在 `/api/` 后面，由 nginx 反代到本机 `127.0.0.1:3210`，并剥掉 `/api` 前缀。除 `/healthz` 外都要 `Authorization: Bearer <令牌>`。

| 方法与路径 | 说明 |
| --- | --- |
| `GET /healthz` | 存活检查，返回 `{"ok":true}`，不需要令牌 |
| `GET /saves` | 列出云端存档的元数据，按保存时间倒序；响应带 `capabilities.gzip`（本服务端恒为 `true`），新客户端据此决定要不要按 gzip 上传，老客户端不读这个字段 |
| `PUT /saves/<id>` | 上传一份存档；查询参数带 `name` / `season` / `appVersion` / `schemaVersion`，请求体是存档 JSON 原文，也可以是 gzip 压缩后的同一份 JSON（带 `Content-Encoding: gzip`） |
| `GET /saves/<id>` | 原样取回那份 JSON；请求头接受 gzip 时直接发落盘的那份 gzip 字节（`Content-Encoding: gzip` + `Vary: Accept-Encoding`），否则发明文 |
| `DELETE /saves/<id>` | 删除云端这份存档，本机存档不受影响 |

落盘形式：`<id>.json.gz`（gzip 后的存档原文）加 `<id>.meta.json`（元数据）。写入都是先写临时文件再 `rename`。上传时无论请求体压没压过，落盘的都是服务端自己压的那一份，所以老存档和新存档在磁盘上没有区别。

## 服务端限制

- 存档 id 只允许 `^[a-z0-9][a-z0-9-]{0,63}$`，从根上挡住路径穿越。
- 单份上限默认 64 MiB（`CLOUD_SAVES_MAX_BYTES`），份数上限默认 200（`CLOUD_SAVES_MAX_COUNT`）；覆盖已有 id 不受份数上限影响。
- 请求体带 `Content-Encoding: gzip`（或 `x-gzip`）时先解压再校验，解压后的体积同样受 64 MiB 约束，防止压缩炸弹；其它编码返回 415，不是合法 gzip 返回 400。
- 令牌只在启动时读一次，只保留 SHA-256 摘要，比对用定长时间比较；日志和报错里不出现令牌。读不到令牌文件或令牌短于 16 位就直接退出（fail closed）。
- 下载时复算 SHA-256 并与元数据比对（发 gzip 之前先解压算一遍），不一致返回 500，不会把损坏的内容吐给前端。
- 只监听 `127.0.0.1`，不直接对外；没有 CORS 头，只给同源的 nginx 用。

## 部署（腾讯云 dyp02）

```sh
# 1. 目录与令牌（令牌随机生成，值不打印、不进仓库）
install -d -m 700 /www/server/football-saves
umask 077 && openssl rand -hex 24 > /www/server/football-saves/.token

# 2. 服务端脚本
install -m 600 server/cloud-saves.mjs /www/server/football-saves/cloud-saves.mjs
```

`/etc/systemd/system/football-cloud-saves.service`：

```ini
[Unit]
Description=Football cloud save cabinet
After=network.target

[Service]
Type=simple
User=root
Environment=CLOUD_SAVES_DIR=/www/server/football-saves
Environment=CLOUD_SAVES_PORT=3210
Environment=CLOUD_SAVES_TOKEN_FILE=/www/server/football-saves/.token
ExecStart=/www/server/nodejs/v16.18.0/bin/node /www/server/football-saves/cloud-saves.mjs
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
```

nginx（`/www/server/panel/vhost/nginx/football-personal.conf`，加在 443 那个 `server` 块里、`location /` 之前）：

```nginx
    # 云存档文件柜：见 docs/cloud-saves.md
    location ^~ /api/ {
        proxy_pass http://127.0.0.1:3210/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        client_max_body_size 64m;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }
```

`^~` 必须保留：它让 `/api/` 优先于 vhost 里那条按扩展名返回 404 的正则 location。`proxy_pass` 结尾的斜杠负责剥掉 `/api` 前缀。`client_max_body_size` 必须放宽，否则 nginx 默认 1 MB 就会挡掉存档。

这里刻意**不写 `add_header`**：nginx 的 `add_header` 在子层级会整块覆盖父层级，在这个 location 里加一条会把 vhost 继承的 `X-Content-Type-Options` 和 `Referrer-Policy` 顶掉。`Cache-Control: no-store` 由服务端自己发。

改完 `nginx -t` 通过后 `nginx -s reload`（不重启 nginx）。

### 升级到支持 gzip 的版本

只换服务端脚本再重启服务，nginx 配置不用动：

```sh
install -m 600 server/cloud-saves.mjs /www/server/football-saves/cloud-saves.mjs
systemctl restart football-cloud-saves
```

- 磁盘上的老存档不用迁移：落盘格式没变，列表、下载、删除都照旧。
- 请求头 `Content-Encoding` / `Accept-Encoding` 按上面这段配置是原样透传给后端的，响应已经带 `Content-Encoding: gzip` 时 nginx 不会再压一次；这两条已在生产 vhost 上核对过（2026-12-23，见「已验证」）。
- 2026-12-23 在 dyp02 上按这两条命令升过一次：旧脚本和目录里的存档先备份到 `/www/backups/football-saves/20261223-004617`，回滚就是把那份旧脚本装回去再重启。
- 前端是 capability 协商的：服务端没升级时 `GET /saves` 没有 `capabilities` 字段，客户端按明文上传，不会把压缩过的字节发给老服务端。

## 客户端怎么用

设置页 → 云存档：

1. 填服务地址（默认 `/api`，也就是同源）和令牌，点「保存并连接」。令牌只存在这台浏览器的 localStorage 里，不进构建产物。
2. 「上传当前存档」把当前存档完整传上去，可以先起个名字。
3. 列表里每份存档可以「下载」（会覆盖本机当前存档，下载前有确认）或「删除」（只删云端）。

上传和下载期间面板会显示阶段（打包 / 上传 / 下载 / 写入本机）、进度条、已传字节与速度，并给一个「取消」。两端的口径不同：上传的字节数是浏览器压完之后真正发出去的量（14 季存档约 0.81 MB），下载的字节数是浏览器解开之后的量，也就是列表里显示的存档大小（同一份存档 9.97 MB）。所以下载那一行的速度是「解开后的字节 / 秒」，会比链路实际速度高，横向比较时不要把两个方向直接对上。服务端支持 gzip 时上传体先在浏览器里压好再发，否则退回明文。

进度条刻意不加 CSS 过渡动画：下载时字节流事件很密，每次更新都会打断上一段过渡，实测条子会一直停在个位数百分比（内联宽度 99.8% 时渲染只有 9.3%）。直接按百分比渲染才跟得上真实进度。

面板不会自动上传，也不会自动下载。

## 已验证

- 客户端单测 16 项：配置读写、列表（含 `capabilities` 缺省）、上传（明文 / gzip 头 / 压缩不可用退回明文 / 紧凑 JSON）、下载（含流式进度）、删除、id 校验、取消、各类失败信息。
- 服务端本地实测：401 未授权、400 坏 JSON 与路径穿越、404 不存在、413 超限、409 份数上限、500 校验失败（不泄露内部细节）、删除后列表为空；日志里没有令牌。
- gzip 改造后的服务端本地实测 15 项：明文上传、gzip 上传（落盘与列表字节按解压后原文）、`capabilities`、gzip 下载的响应头与内容、客户端不接受 gzip 时仍发明文、415 不支持的编码、400 坏 gzip、删除。
- 浏览器端到端（**生产包** `dist/personal` + 临时反代 + 本机柜子，CDP 限速 200 KB/s，14 季存档）：上传出现「打包 → 上传」两个阶段、40 次进度更新，线上请求体 850,770 字节（明文 10,454,489 字节）；下载出现「下载」阶段并流式报进度，响应体 864,228 字节（`Content-Encoding: gzip`），解压后与上传的正文逐字节相同。下载前先把本机换成另一个世界，下载并真实刷新后本机 `world` 的哈希与上传那份一致；390 宽手机视口同样通过。传到 15% 时点「取消」，柜子目录没有多出文件、也没有 `.tmp`，控制台零错误。
- 进度条跟踪：逐帧采样确认渲染宽度与内联宽度一致（最大偏差 0.1 个百分点）。
- 取消上传会让服务端打一行 `[cloud-saves] PUT /saves/<id> 失败：aborted`，这是预期日志，不影响后续请求。
- 生产环境（2026-12-23，升级当天）：服务器 Node 16.18.0 在临时目录、临时端口上自测新脚本 14 项全过；换上后经 nginx 核验 15 项全过 —— 无令牌 401、`capabilities.gzip`、gzip 下载的响应头与落盘字节一致（1,460,046 字节，未被二次压缩）、解压后长度与 SHA-256 都等于元数据、明文下载一致、`Content-Encoding: br` 返回 415、坏 gzip 返回 400、存档目录文件清单前后不变且没有 `.tmp`。核对的是真实 vhost `football-personal.conf`（只有它反代 3210）；全局 nginx 的 `gzip_types` 不含 JSON，也没有 `gunzip` 指令。核验只有只读下载加两个不写入的负例，没有新增或删除任何存档。
- 未做：多设备真实网络下的表现；没有在生产域名上用真实浏览器跑一遍上传下载（那要把令牌填进浏览器并往柜子里写一份存档）。

## 排错

- 「无法连接云存档服务」：服务没起来，或地址填错。`curl -s http://127.0.0.1:3210/healthz` 应该在服务器上返回 `{"ok":true}`。
- 「令牌无效或已失效」：令牌文件与浏览器里填的不一致。
- 413：存档超过上限，调 `CLOUD_SAVES_MAX_BYTES` 和 nginx 的 `client_max_body_size`。
- 415「不支持的请求编码」：请求体带了 `Content-Encoding`，但不是 gzip。正常客户端不会发这种请求。
- 400「存档不是合法的 gzip」：压缩后的字节坏了，通常是中间有代理改写了请求体。
- 云端存档版本过旧：这是预期行为，前端闸门会拒绝旧 schema，需要在对应版本里重新导出再上传。
