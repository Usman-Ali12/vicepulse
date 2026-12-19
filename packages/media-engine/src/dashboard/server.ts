import { createReadStream, promises as fs } from 'node:fs';
import * as http from 'node:http';
import { randomBytes } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import { appendLiveMarker, loadLiveMarkers, removeLastLiveMarker } from '../clipping/live-markers';
import { DASHBOARD_HTML, MARK_HTML } from './page';
import { JobRunner } from './jobs';
import { BadRequest, configInfo, handleAction, listRecordings } from './server-routes';
import type { Encoder } from '../clipping/render';

export interface DashboardOptions {
  /** Folder to watch. Every clips.json below it is shown. live-markers.json is saved here. */
  root: string;
  port?: number;
  /** Let other devices on your Wi-Fi (your phone) connect. Needs the access code printed at start. */
  lan?: boolean;
  /** 'auto' tries Intel QuickSync and falls back to the CPU encoder. */
  encoder?: Encoder;
}

export interface Dashboard {
  port: number;
  token?: string;
  localUrl: string;
  lanUrl?: string;
  markUrl: string;
  /** Resolves when every queued job has finished (used by tests). */
  idle: () => Promise<void>;
  close: () => Promise<void>;
}

export type Decision = 'pending' | 'approved' | 'rejected';

const MIME: Record<string, string> = { '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };

async function findClipFiles(dir: string, depth = 0, out: string[] = []): Promise<string[]> {
  if (depth > 4) return out;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await findClipFiles(full, depth + 1, out);
    else if (e.name === 'clips.json') out.push(full);
  }
  return out;
}

const decisionsFile = (dir: string) => path.join(dir, 'decisions.json');

async function readDecisions(dir: string): Promise<Record<string, Decision>> {
  try {
    return JSON.parse(await fs.readFile(decisionsFile(dir), 'utf8'));
  } catch {
    return {};
  }
}

async function exists(p: string) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function listClips(root: string) {
  const out: any[] = [];
  for (const file of await findClipFiles(root)) {
    const dir = path.dirname(file);
    let data: any;
    try {
      data = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
      continue;
    }
    const decisions = await readDecisions(dir);
    const rel = path.relative(root, dir).split(path.sep).join('/');
    for (const r of data.rendered ?? []) {
      const name = path.basename(String(r.file ?? '').replace(/\\/g, '/'));
      if (!name || !(await exists(path.join(dir, name)))) continue;
      const thumbName = r.thumbnail ? path.basename(String(r.thumbnail).replace(/\\/g, '/')) : '';
      const mediaPath = (n: string) => `/media?p=${encodeURIComponent(rel ? `${rel}/${n}` : n)}`;
      const c = r.candidate ?? {};
      out.push({
        id: rel ? `${rel}/${name}` : name,
        rank: c.rank,
        startSec: c.startSec,
        endSec: c.endSec,
        score: c.score,
        kinds: c.kinds ?? [],
        confidence: c.confidence ?? 'high',
        manual: !!c.manual,
        hook: r.hook,
        media: mediaPath(name),
        thumb: thumbName ? mediaPath(thumbName) : undefined,
        path: path.join(dir, name),
        decision: (decisions[name] ?? 'pending') as Decision,
      });
    }
  }
  return out;
}

async function setDecision(root: string, id: string, decision: Decision) {
  if (!['pending', 'approved', 'rejected'].includes(decision)) throw new Error('bad decision');
  const full = safeResolve(root, id);
  if (!full) throw new Error('bad id');
  const dir = path.dirname(full);
  const decisions = await readDecisions(dir);
  decisions[path.basename(full)] = decision;
  await fs.writeFile(decisionsFile(dir), JSON.stringify(decisions, null, 2), 'utf8');
}

/** Resolves a path under root, or returns undefined if it would leave root. */
function safeResolve(root: string, rel: string): string | undefined {
  const full = path.resolve(root, rel);
  const base = path.resolve(root) + path.sep;
  return full.startsWith(base) ? full : undefined;
}

function json(res: http.ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<any> {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 10_000) throw new Error('too big');
  }
  return data ? JSON.parse(data) : {};
}

async function serveMedia(root: string, rel: string, req: http.IncomingMessage, res: http.ServerResponse) {
  const full = safeResolve(root, rel);
  const type = full ? MIME[path.extname(full).toLowerCase()] : undefined;
  if (!full || !type) return json(res, 403, { error: 'not allowed' });
  let stat;
  try {
    stat = await fs.stat(full);
  } catch {
    return json(res, 404, { error: 'not found' });
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range) {
    let start = range[1] ? parseInt(range[1], 10) : 0;
    let end = range[2] ? parseInt(range[2], 10) : stat.size - 1;
    if (!range[1] && range[2]) {
      start = Math.max(0, stat.size - parseInt(range[2], 10));
      end = stat.size - 1;
    }
    if (start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    return createReadStream(full, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': stat.size });
  createReadStream(full).pipe(res);
}

export async function startDashboard(opts: DashboardOptions): Promise<Dashboard> {
  const root = path.resolve(opts.root);
  await fs.mkdir(root, { recursive: true });
  const markersFile = path.join(root, 'live-markers.json');
  const token = opts.lan ? randomBytes(9).toString('base64url') : undefined;
  const jobs = new JobRunner();
  const ctx = { root, jobs, encoder: opts.encoder, liveMarkersFile: markersFile };

  const markerState = async (list?: Awaited<ReturnType<typeof loadLiveMarkers>>) => {
    const l = list ?? (await loadLiveMarkers(markersFile));
    return { count: l.length, last: l[l.length - 1]?.at, markers: l.slice(-20) };
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      // Phone access needs the access code (in the link, then remembered in a cookie).
      if (token) {
        const cookie = /(?:^|;\s*)vp=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
        const given = url.searchParams.get('t') ?? cookie;
        if (given !== token) return json(res, 401, { error: 'open the link printed in the terminal (it has the access code)' });
        if (cookie !== token) res.setHeader('Set-Cookie', `vp=${token}; Path=/; HttpOnly; SameSite=Strict`);
      }
      if (req.method === 'POST' && req.headers['x-vicepulse'] !== '1') return json(res, 403, { error: 'forbidden' });

      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(DASHBOARD_HTML);
      }
      if (req.method === 'GET' && url.pathname === '/mark') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(MARK_HTML);
      }
      if (req.method === 'GET' && url.pathname === '/api/clips') return json(res, 200, { clips: await listClips(root) });
      if (req.method === 'GET' && url.pathname === '/media') return serveMedia(root, url.searchParams.get('p') ?? '', req, res);
      if (req.method === 'GET' && url.pathname === '/api/markers') return json(res, 200, await markerState());
      if (req.method === 'GET' && url.pathname === '/api/config') return json(res, 200, await configInfo(ctx));
      if (req.method === 'GET' && url.pathname === '/api/recordings') return json(res, 200, { recordings: await listRecordings(root) });
      if (req.method === 'GET' && url.pathname === '/api/jobs') return json(res, 200, { jobs: jobs.list() });
      if (req.method === 'POST' && ['/api/preview', '/api/analyze', '/api/manual', '/api/audio-check'].includes(url.pathname)) {
        return json(res, 200, await handleAction(ctx, url.pathname.slice(5), await readBody(req)));
      }
      if (req.method === 'POST' && url.pathname === '/api/decision') {
        const body = await readBody(req);
        await setDecision(root, String(body.id ?? ''), body.decision);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/mark') {
        return json(res, 200, await markerState(await appendLiveMarker(markersFile, { at: new Date().toISOString() })));
      }
      if (req.method === 'POST' && url.pathname === '/api/mark/undo') return json(res, 200, await markerState(await removeLastLiveMarker(markersFile)));
      return json(res, 404, { error: 'not found' });
    } catch (e: any) {
      return json(res, e instanceof BadRequest ? 400 : 400, { error: String(e?.message ?? e) });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 4173, opts.lan ? '0.0.0.0' : '127.0.0.1', () => resolve());
  });
  const port = (server.address() as { port: number }).port;

  const lanIp = opts.lan
    ? Object.values(os.networkInterfaces())
        .flat()
        .find((i) => i && i.family === 'IPv4' && !i.internal)?.address
    : undefined;
  const q = token ? `?t=${token}` : '';
  return {
    port,
    token,
    localUrl: `http://localhost:${port}/${q}`,
    lanUrl: lanIp ? `http://${lanIp}:${port}/${q}` : undefined,
    markUrl: lanIp ? `http://${lanIp}:${port}/mark${q}` : `http://localhost:${port}/mark${q}`,
    idle: () => jobs.idle(),
    close: () => new Promise<void>((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}
