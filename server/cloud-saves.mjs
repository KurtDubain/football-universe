#!/usr/bin/env node
/**
 * 云存档文件柜。
 *
 * 只做「手动上传 / 手动下载」：把设置页导出的那份存档 JSON 原样存下来，
 * 需要时原样取回。不做账号、不做自动同步、不解析也不改写存档内容 ——
 * 结构校验仍然由前端的存档闸门负责，所以这里存什么就还什么。
 *
 * 部署见 docs/cloud-saves.md。零依赖，Node 16+ 可跑。
 *
 * 环境变量：
 *   CLOUD_SAVES_PORT        监听端口，默认 3210
 *   CLOUD_SAVES_HOST        监听地址，默认 127.0.0.1（只给本机 nginx 反代）
 *   CLOUD_SAVES_DIR         存档目录，默认 /www/server/football-saves
 *   CLOUD_SAVES_TOKEN_FILE  令牌文件，默认 <目录>/.token
 *   CLOUD_SAVES_MAX_BYTES   单份存档上限，默认 64 MiB
 *   CLOUD_SAVES_MAX_COUNT   存档份数上限，默认 200
 */
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createGunzip, gzipSync, gunzipSync } from 'node:zlib';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const PORT = Number.parseInt(process.env.CLOUD_SAVES_PORT ?? '3210', 10);
const HOST = process.env.CLOUD_SAVES_HOST ?? '127.0.0.1';
const DIR = resolve(process.env.CLOUD_SAVES_DIR ?? '/www/server/football-saves');
const TOKEN_FILE = resolve(process.env.CLOUD_SAVES_TOKEN_FILE ?? join(DIR, '.token'));
const MAX_BYTES = Number.parseInt(process.env.CLOUD_SAVES_MAX_BYTES ?? String(64 * 1024 * 1024), 10);
const MAX_COUNT = Number.parseInt(process.env.CLOUD_SAVES_MAX_COUNT ?? '200', 10);

/** 存档 id 只允许小写字母、数字和连字符，从根上挡住路径穿越。 */
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_NAME_LENGTH = 80;
const MAX_VERSION_LENGTH = 32;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * 令牌只在启动时读一次，且只留 SHA-256 摘要：比对用定长时间比较，
 * 日志与报错里永远不出现令牌本身。读不到或太短就直接退出（fail closed）。
 */
let tokenDigest;
try {
  const raw = (await readFile(TOKEN_FILE, 'utf8')).trim();
  if (raw.length < 16) throw new Error('令牌长度不足 16 位');
  tokenDigest = createHash('sha256').update(raw, 'utf8').digest();
} catch (error) {
  console.error(`[cloud-saves] 无法读取令牌文件 ${TOKEN_FILE}：${error.message}`);
  process.exit(1);
}

function isAuthorized(header) {
  if (typeof header !== 'string') return false;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  const digest = createHash('sha256').update(match[1].trim(), 'utf8').digest();
  return timingSafeEqual(digest, tokenDigest);
}

function send(res, status, body) {
  if (status === 204) {
    res.writeHead(204, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end();
    return;
  }
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

/** 客户端是否接受 gzip 响应；q=0 视为不接受。 */
function acceptsGzip(req) {
  const header = req.headers['accept-encoding'];
  if (typeof header !== 'string') return false;
  return header.split(',').some((part) => {
    const [name, ...params] = part.trim().split(';').map((piece) => piece.trim());
    if (name.toLowerCase() !== 'gzip') return false;
    const q = params.find((piece) => piece.toLowerCase().startsWith('q='));
    if (!q) return true;
    const value = Number.parseFloat(q.slice(2));
    return Number.isFinite(value) && value > 0;
  });
}

/**
 * 解压请求体，并把解压后的体积也限制在 MAX_BYTES 以内（防压缩炸弹）。
 * 不用 zlib 的 maxOutputLength，是为了在 Node 16 上也能跑。
 */
function gunzipCapped(raw) {
  return new Promise((resolve, reject) => {
    const gunzip = createGunzip();
    const chunks = [];
    let size = 0;
    gunzip.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        gunzip.destroy(new HttpError(413, '存档超出云端大小上限'));
        return;
      }
      chunks.push(chunk);
    });
    gunzip.on('end', () => resolve(Buffer.concat(chunks)));
    gunzip.on('error', (error) => reject(error));
    gunzip.end(raw);
  });
}

/** 请求体按 Content-Encoding 解码；没有编码头就原样返回。 */
async function decodeBody(req, raw) {
  const encoding = (req.headers['content-encoding'] ?? '').toString().trim().toLowerCase();
  if (encoding === '' || encoding === 'identity') return raw;
  if (encoding !== 'gzip' && encoding !== 'x-gzip') {
    throw new HttpError(415, '不支持的请求编码');
  }
  try {
    return await gunzipCapped(raw);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, '存档不是合法的 gzip');
  }
}

async function readBody(req) {
  const declared = Number.parseInt(req.headers['content-length'] ?? '', 10);
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    throw new HttpError(413, '存档超出云端大小上限');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new HttpError(413, '存档超出云端大小上限');
    chunks.push(chunk);
  }
  return await decodeBody(req, Buffer.concat(chunks));
}

const dataPath = (id) => join(DIR, `${id}.json.gz`);
const metaPath = (id) => join(DIR, `${id}.meta.json`);

async function writeAtomically(path, contents) {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, contents, { mode: 0o600 });
  await rename(temporary, path);
}

async function readMeta(id) {
  try {
    const parsed = JSON.parse(await readFile(metaPath(id), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function listSaves() {
  const entries = await readdir(DIR);
  const ids = entries
    .filter((name) => name.endsWith('.meta.json'))
    .map((name) => name.slice(0, -'.meta.json'.length))
    .filter((id) => ID_PATTERN.test(id));
  const metas = [];
  for (const id of ids) {
    const meta = await readMeta(id);
    if (meta) metas.push(meta);
    else console.warn(`[cloud-saves] 跳过损坏的元数据：${id}`);
  }
  metas.sort((a, b) => String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? '')));
  return metas;
}

function requireId(pathname) {
  const id = pathname.slice('/saves/'.length);
  if (!ID_PATTERN.test(id)) throw new HttpError(400, '存档 id 无效');
  return id;
}

function readMetaInput(searchParams) {
  const rawName = (searchParams.get('name') ?? '').trim().slice(0, MAX_NAME_LENGTH);
  const season = Number.parseInt(searchParams.get('season') ?? '0', 10);
  const appVersion = (searchParams.get('appVersion') ?? '').trim().slice(0, MAX_VERSION_LENGTH);
  const schemaVersion = Number.parseInt(searchParams.get('schemaVersion') ?? '0', 10);
  return {
    name: rawName.length > 0 ? rawName : '未命名存档',
    season: Number.isFinite(season) && season >= 0 ? season : 0,
    appVersion,
    schemaVersion: Number.isFinite(schemaVersion) ? schemaVersion : 0,
  };
}

async function handlePut(req, res, url) {
  const id = requireId(url.pathname);
  const body = await readBody(req);
  if (body.length === 0) throw new HttpError(400, '存档内容为空');

  // 只做最轻的形状检查：必须是能解析的当前版存档外壳，细节交给前端闸门。
  let parsed;
  try {
    parsed = JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, '存档不是合法 JSON');
  }
  if (!parsed || typeof parsed !== 'object' || typeof parsed.version !== 'number' || !parsed.state) {
    throw new HttpError(400, '存档缺少版本或状态字段');
  }

  const existing = await readMeta(id);
  if (!existing) {
    const count = (await listSaves()).length;
    if (count >= MAX_COUNT) throw new HttpError(409, '云端存档数量已达上限');
  }

  const input = readMetaInput(url.searchParams);
  const text = body.toString('utf8');
  const meta = {
    id,
    name: input.name,
    season: input.season,
    appVersion: input.appVersion,
    schemaVersion: input.schemaVersion,
    savedAt: new Date().toISOString(),
    bytes: Buffer.byteLength(text, 'utf8'),
    sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
  };

  await writeAtomically(dataPath(id), gzipSync(body, { level: 6 }));
  await writeAtomically(metaPath(id), `${JSON.stringify(meta, null, 2)}\n`);
  send(res, 201, meta);
}

async function handleGet(req, res, url) {
  const id = requireId(url.pathname);
  const meta = await readMeta(id);
  if (!meta) throw new HttpError(404, '云端没有这份存档');
  let stored;
  try {
    stored = await readFile(dataPath(id));
  } catch {
    throw new HttpError(500, '云端存档数据缺失或已损坏');
  }
  let text;
  try {
    text = gunzipSync(stored).toString('utf8');
  } catch {
    throw new HttpError(500, '云端存档数据缺失或已损坏');
  }
  const digest = createHash('sha256').update(text, 'utf8').digest('hex');
  if (meta.sha256 && digest !== meta.sha256) throw new HttpError(500, '云端存档校验失败');
  if (acceptsGzip(req)) {
    // 落盘时就是 gzip：客户端接受 gzip 时直接发这份字节，省掉解压再压缩。
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Content-Length': stored.length,
      'Vary': 'Accept-Encoding',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(stored);
    return;
  }
  send(res, 200, text);
}

async function handleDelete(res, url) {
  const id = requireId(url.pathname);
  const meta = await readMeta(id);
  if (!meta) throw new HttpError(404, '云端没有这份存档');
  await rm(metaPath(id), { force: true });
  await rm(dataPath(id), { force: true });
  send(res, 204);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const method = req.method ?? 'GET';

  const run = async () => {
    if (url.pathname === '/healthz') {
      send(res, 200, { ok: true });
      return;
    }
    if (!isAuthorized(req.headers.authorization)) throw new HttpError(401, '令牌无效或已失效');

    if (url.pathname === '/saves') {
      if (method !== 'GET') throw new HttpError(405, '不支持的方法');
      // capabilities 让新客户端知道能不能按 gzip 上传；老客户端不读这个字段。
      send(res, 200, { saves: await listSaves(), capabilities: { gzip: true } });
      return;
    }
    if (url.pathname.startsWith('/saves/')) {
      if (method === 'PUT') return handlePut(req, res, url);
      if (method === 'GET') return handleGet(req, res, url);
      if (method === 'DELETE') return handleDelete(res, url);
      throw new HttpError(405, '不支持的方法');
    }
    throw new HttpError(404, '没有这个接口');
  };

  run().catch((error) => {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error(`[cloud-saves] ${method} ${url.pathname} 失败：${error.message}`);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    send(res, status, { error: status >= 500 ? '云端内部错误' : error.message });
  });
});

await mkdir(DIR, { recursive: true, mode: 0o700 });
server.listen(PORT, HOST, () => {
  console.log(`[cloud-saves] 监听 ${HOST}:${PORT}，目录 ${DIR}`);
});
