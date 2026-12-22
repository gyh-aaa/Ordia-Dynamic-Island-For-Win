import https, { RequestOptions } from 'node:https';
import http, { IncomingMessage } from 'node:http';
import tls from 'node:tls';
import { isIP } from 'node:net';
import { Settings, Group, Listing, Prepared, assertPreparedMatches, parseListing, parsePrepared } from '../shared/types';

const PREFIX = '/api/component-tests/web';

class WorkbenchHttpError extends Error {
  readonly code?: string;

  constructor(readonly status: number, body: string) {
    super(`服务端返回 HTTP ${status}${body ? `：${body.slice(0, 300)}` : ''}`);
    try {
      const result = JSON.parse(body);
      if (result?.schema === 'canvas-component-tests-error-v1' && typeof result.error?.code === 'string') {
        this.code = result.error.code;
      }
    } catch { /* Older workbench versions may return plain text. */ }
  }
}
export function serviceOrigin(input: string): URL {
  const u = URL.parse(input);
  if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:') || u.href !== `${u.origin}/`)
    throw new Error('请输入 HTTP 或 HTTPS 服务地址，只填写协议、主机和端口');
  return u;
}
function fingerprint(s: tls.TLSSocket): string {
  const cert = s.getPeerCertificate();
  if (!cert?.raw) throw new Error('服务端未提供证书');
  return cert.fingerprint256.replace(/:/g, '').toUpperCase();
}
async function pinnedSocket(url: URL, pin: string): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: url.hostname, port: Number(url.port || 443), servername: isIP(url.hostname) ? undefined : url.hostname, rejectUnauthorized: false });
    socket.setTimeout(30000, () => socket.destroy(new Error('连接服务端超时')));
    socket.once('error', reject);
    socket.once('secureConnect', () => {
      try {
        const cert = socket.getPeerCertificate();
        if (fingerprint(socket) !== pin.replace(/:/g, '').toUpperCase()) throw new Error('服务端证书指纹已变化，请在设置中重新核对');
        if (Date.now() < Date.parse(cert.valid_from) || Date.now() > Date.parse(cert.valid_to)) throw new Error('服务端证书已过期或尚未生效');
        const hostError = tls.checkServerIdentity(url.hostname, cert);
        if (hostError) throw new Error('服务端证书主机名不匹配：' + hostError.message);
        socket.setTimeout(0); socket.removeListener('error', reject); resolve(socket);
      } catch (error) { socket.destroy(); reject(error); }
    });
  });
}
export async function probeCertificate(serviceUrl: string): Promise<{ fingerprint: string; subject: string; issuer: string; validTo: string; trusted: boolean; hostValid: boolean }> {
  const u = serviceOrigin(serviceUrl);
  if (u.protocol !== 'https:') throw new Error('只有 HTTPS 服务地址可以读取证书');
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: u.hostname, port: Number(u.port || 443), servername: isIP(u.hostname) ? undefined : u.hostname, rejectUnauthorized: false });
    socket.setTimeout(15000, () => socket.destroy(new Error('连接服务端超时')));
    socket.once('error', reject);
    socket.once('secureConnect', () => {
      try {
        const c = socket.getPeerCertificate();
        resolve({ fingerprint: fingerprint(socket), subject: String(c.subject?.CN || ''), issuer: String(c.issuer?.CN || ''), validTo: c.valid_to || '', trusted: socket.authorized, hostValid: !tls.checkServerIdentity(u.hostname, c) });
      } catch (e) { reject(e); } finally { socket.end(); }
    });
  });
}
export function endpoint(settings: Settings, relative: string): URL {
  const origin = serviceOrigin(settings.serviceUrl);
  const url = new URL(relative, origin);
  if (url.origin !== origin.origin || !url.pathname.startsWith(`${PREFIX}/`) || url.username || url.password || url.hash)
    throw new Error('服务端返回了非预期下载地址');
  return url;
}
export async function request(settings: Settings, url: URL, method = 'GET', body?: string, timeout = 60000, signal?: AbortSignal): Promise<IncomingMessage> {
  if (url.origin !== serviceOrigin(settings.serviceUrl).origin) throw new Error('请求目标与配置服务不一致');
  signal?.throwIfAborted();
  const transport = url.protocol === 'https:' ? https : http;
  const socket = transport === https && settings.pinnedFingerprint ? await pinnedSocket(url, settings.pinnedFingerprint) : undefined;
  return new Promise((resolve, reject) => {
    const options: RequestOptions = { method, headers: body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}, timeout, signal };
    if (socket) { options.agent = false; options.createConnection = () => socket; options.rejectUnauthorized = false; }
    const req = transport.request(url, options, res => {
      const status = res.statusCode || 0;
      if (status < 200 || status >= 300) {
        let message = ''; res.setEncoding('utf8');
        res.on('data', (chunk: string) => { message += chunk.slice(0, 4096 - message.length); });
        res.once('error', reject);
        res.on('end', () => reject(new WorkbenchHttpError(status, message)));
      } else resolve(res);
    });
    req.on('timeout', () => req.destroy(new Error('服务端响应超时')));
    req.on('error', reject);
    req.end(body);
  });
}
async function jsonResponse(res: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []; let bytes = 0;
  for await (const chunk of res) { bytes += chunk.length; if (bytes > 20_000_000) throw new Error('服务端响应过大'); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Error('服务端返回的 JSON 无效'); }
}
export async function getListing(settings: Settings, signal?: AbortSignal): Promise<Listing> {
  return parseListing(await jsonResponse(await request(settings, endpoint(settings, `${PREFIX}/list`), 'GET', undefined, 60000, signal)));
}
export async function prepare(settings: Settings, group: Group): Promise<Prepared> {
  const body = JSON.stringify({ taskId: group.taskId, platform: group.platform, versionKey: group.versionKey });
  const result = parsePrepared(await jsonResponse(await request(settings, endpoint(settings, `${PREFIX}/prepare`), 'POST', body, 600000)));
  assertPreparedMatches(group, result);
  endpoint(settings, result.downloadUrl);
  return result;
}

export async function prepareArchive(settings: Settings, group: Group, refreshGroup: () => Promise<Group>): Promise<{ group: Group; prepared?: Prepared }> {
  try {
    return { group, prepared: await prepare(settings, group) };
  } catch (error) {
    if (!(error instanceof WorkbenchHttpError && error.status === 409) &&
        !(error instanceof Error && error.message.includes('版本已变化'))) throw error;
  }

  const current = await refreshGroup();
  try {
    return { group: current, prepared: await prepare(settings, current) };
  } catch (error) {
    if (error instanceof WorkbenchHttpError && error.status === 409 && error.code === 'TEST_FORMAL_ARCHIVE_MISMATCH') {
      return { group: current };
    }
    throw error;
  }
}

export async function requestDeliveryArchive(settings: Settings, group: Group, signal: AbortSignal): Promise<IncomingMessage> {
  const deliveryPath = `${PREFIX}/delivery/${encodeURIComponent(group.taskId)}/${group.platform}/download`;
  return request(settings, endpoint(settings, deliveryPath), 'GET', undefined, 1_200_000, signal);
}
