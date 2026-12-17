# 云存档文件柜

一个只存文件的柜子：把设置页导出的那份存档 JSON 原样存下来，需要时原样取回。

**它不是账号系统，也不会自动同步。** 上传和下载都要手动点；没有登录、没有多用户、没有冲突合并、没有存档分支。游戏本身仍然完全在浏览器里跑，离线可玩，不连这个柜子也照样能玩。

## 为什么是这样

设置页早就有「导出存档」和「导入存档」。云存档只是把这两件事接到一个服务器路径上，让换设备、存多份、回头玩某个赛季都不必再手动搬文件。

存档内容**原样上传、原样取回**，服务端不解析也不改写。结构校验仍然由前端的存档闸门（`importCurrentSave` → `parseCurrentSave`）负责，所以版本不对的云端存档会被原样拒绝，而不是被悄悄写进本机。

## 代码在哪

| 位置 | 作用 |
| --- | --- |
| `server/cloud-saves.mjs` | 服务端，零依赖 Node 16+ 即可运行 |
| `src/services/cloud-saves.ts` | 浏览器客户端：配置、列表、上传、下载、删除 |
| `src/components/CloudSavePanel.tsx` | 设置页「云存档」面板 |
| `src/services/cloud-saves.test.ts` | 客户端单测（10 项） |

面板只在个人版出现（`ALLOW_CUSTOM_CONTENT`），因为参赛版本来就不支持手动导入。

## 接口

所有接口都在 `/api/` 后面，由 nginx 反代到本机 `127.0.0.1:3210`，并剥掉 `/api` 前缀。除 `/healthz` 外都要 `Authorization: Bearer <令牌>`。

| 方法与路径 | 说明 |
| --- | --- |
| `GET /healthz` | 存活检查，返回 `{"ok":true}`，不需要令牌 |
| `GET /saves` | 列出云端存档的元数据，按保存时间倒序 |
| `PUT /saves/<id>` | 上传一份存档；查询参数带 `name` / `season` / `appVersion` / `schemaVersion`，请求体就是导出的 JSON 原文 |
| `GET /saves/<id>` | 原样取回那份 JSON |
| `DELETE /saves/<id>` | 删除云端这份存档，本机存档不受影响 |

落盘形式：`<id>.json.gz`（gzip 后的存档原文）加 `<id>.meta.json`（元数据）。写入都是先写临时文件再 `rename`。

## 服务端限制

- 存档 id 只允许 `^[a-z0-9][a-z0-9-]{0,63}$`，从根上挡住路径穿越。
- 单份上限默认 64 MiB（`CLOUD_SAVES_MAX_BYTES`），份数上限默认 200（`CLOUD_SAVES_MAX_COUNT`）；覆盖已有 id 不受份数上限影响。
- 令牌只在启动时读一次，只保留 SHA-256 摘要，比对用定长时间比较；日志和报错里不出现令牌。读不到令牌文件或令牌短于 16 位就直接退出（fail closed）。
- 下载时复算 SHA-256 并与元数据比对，不一致返回 500，不会把损坏的内容吐给前端。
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

## 客户端怎么用

设置页 → 云存档：

1. 填服务地址（默认 `/api`，也就是同源）和令牌，点「保存并连接」。令牌只存在这台浏览器的 localStorage 里，不进构建产物。
2. 「上传当前存档」把当前存档完整传上去，可以先起个名字。
3. 列表里每份存档可以「下载」（会覆盖本机当前存档，下载前有确认）或「删除」（只删云端）。

面板不会自动上传，也不会自动下载。

## 已验证

- 客户端单测 10 项：配置读写、列表、上传、下载、删除、id 校验、各类失败信息。
- 服务端本地实测：401 未授权、400 坏 JSON 与路径穿越、404 不存在、413 超限、409 份数上限、500 校验失败（不泄露内部细节）、删除后列表为空；日志里没有令牌。
- 浏览器端到端（开发服务器 + 本地柜子）：种子 20260730 建宇宙 A → 连接 → 上传 → 重置并用种子 11111 建宇宙 B → 从云端下载 → 本机存档的 `world` 与上传那份逐字段哈希一致 → 删除后云端为空，控制台零错误。
- 未做：对**生产包**的浏览器试玩；多设备真实网络下的表现。

## 排错

- 「无法连接云存档服务」：服务没起来，或地址填错。`curl -s http://127.0.0.1:3210/healthz` 应该在服务器上返回 `{"ok":true}`。
- 「令牌无效或已失效」：令牌文件与浏览器里填的不一致。
- 413：存档超过上限，调 `CLOUD_SAVES_MAX_BYTES` 和 nginx 的 `client_max_body_size`。
- 云端存档版本过旧：这是预期行为，前端闸门会拒绝旧 schema，需要在对应版本里重新导出再上传。
