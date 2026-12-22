import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { byteMeter, DownloadPause } from './download-pause';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';
import { ArchiveRecord, Group, Prepared, PreparedFile, Settings, workKey } from '../shared/types';
import { archiveRelative, insideRoot, normalizeZipKey, safeSegment, validateZipPath } from './paths';
import { endpoint, getListing, request, requestDeliveryArchive } from './network';

type ArchiveMetadata = Pick<Prepared, 'id' | 'folderName' | 'versionKey' | 'archiveBytes' | 'archiveSha256'> & {
  source?: 'workbench-delivery';
};
const deliverySizeLimit = 2_000_000_000;

export async function hashFile(file: string): Promise<{ bytes: number; sha256: string }> {
  const h = crypto.createHash('sha256'); let bytes = 0;
  for await (const chunk of fs.createReadStream(file)) { h.update(chunk); bytes += chunk.length; }
  return { bytes, sha256: h.digest('hex') };
}
async function saveZip(response: IncomingMessage, file: string, signal: AbortSignal, progress: (bytes: number, total: number) => void,
  maxBytes: number, expected?: Pick<Prepared, 'archiveBytes' | 'archiveSha256'>, gate?: DownloadPause) {
  const untrack = gate?.track(response);
  try {
    if (!(response.headers['content-type'] || '').toLowerCase().includes('zip')) throw new Error('服务端未返回 ZIP 文件');
    const announced = Number(response.headers['content-length']);
    const total = expected?.archiveBytes ?? (Number.isSafeInteger(announced) && announced > 0 ? announced : 0);
    if (expected && announced > 0 && announced !== total) throw new Error('下载大小与 prepare 结果不一致');
    if (total > maxBytes) throw new Error('ZIP 下载大小超过可用空间或允许的上限');
    const hash = crypto.createHash('sha256'); let bytes = 0;
    const meter = byteMeter(gate, signal, chunk => {
      bytes += chunk.length;
      if (bytes > (total || maxBytes)) throw new Error('下载大小超过预期');
      hash.update(chunk); progress(bytes, total);
    });
    await pipeline(response, meter, fs.createWriteStream(file, { flags: 'wx' }), { signal });
    if (total && bytes !== total) throw new Error(`下载不完整：预期 ${total} 字节，实际 ${bytes} 字节`);
    if (!bytes) throw new Error('ZIP 文件为空');
    const sha256 = hash.digest('hex');
    if (expected && sha256 !== expected.archiveSha256.toLowerCase()) throw new Error('ZIP 的 SHA-256 校验失败');
    return { archiveBytes: bytes, archiveSha256: sha256 };
  } finally { untrack?.(); response.destroy(); }
}

export async function downloadArchive(settings: Settings, prepared: Prepared, file: string, signal: AbortSignal, progress: (bytes: number, total: number) => void, gate?: DownloadPause) {
  await gate?.wait(signal);
  const response = await request(settings, endpoint(settings, prepared.downloadUrl), 'GET', undefined, 90000, signal);
  await saveZip(response, file, signal, progress, prepared.archiveBytes, prepared, gate);
  return prepared;
}

function deliveryFolderName(disposition: string): string {
  const encoded = /(?:^|;)\s*filename\*=UTF-8'[^']*'([^;]+)/i.exec(disposition)?.[1];
  const filename = encoded ? decodeURIComponent(encoded.trim()) : /(?:^|;)\s*filename="([^"]+)"/i.exec(disposition)?.[1];
  if (!filename || !/\.zip$/i.test(filename) || filename.includes('/')) throw new Error('工作台原包缺少有效的文件名');
  return validateZipPath(filename.slice(0, -4));
}

async function currentDeliveryGroup(settings: Settings, group: Group, signal: AbortSignal): Promise<Group> {
  const { groups } = await getListing(settings, signal);
  const current = groups.find(item => workKey(item) === workKey(group));
  if (current?.versionKey !== group.versionKey) throw new Error('作品版本已变化，请刷新工作台列表后重试');
  return current;
}

export async function downloadDeliveryArchive(settings: Settings, group: Group, file: string, signal: AbortSignal,
  progress: (bytes: number, total: number) => void, gate?: DownloadPause): Promise<ArchiveMetadata> {
  await gate?.wait(signal);
  const initial = await currentDeliveryGroup(settings, group, signal);
  const maxBytes = Math.min(deliverySizeLimit, await availableArchiveBytes(path.dirname(file)));
  await gate?.wait(signal);
  const response = await requestDeliveryArchive(settings, initial, signal);
  try {
    const folderName = deliveryFolderName(response.headers['content-disposition'] ?? '');
    const saved = await saveZip(response, file, signal, progress, maxBytes, undefined, gate);
    await gate?.wait(signal);
    const current = await currentDeliveryGroup(settings, initial, signal);
    if (initial.deliveryRevisedAt !== current.deliveryRevisedAt || initial.snapshotId !== current.snapshotId)
      throw new Error('作品版本已变化，请刷新工作台列表后重试');
    return { ...saved, id: group.versionKey, versionKey: group.versionKey, folderName, source: 'workbench-delivery' };
  } finally { response.destroy(); }
}
function expectedFiles(files: unknown[]): Map<string, PreparedFile> {
  const out = new Map<string, PreparedFile>();
  for (const raw of files) {
    if (!raw || typeof raw !== 'object') throw new Error('文件清单含无效项');
    const f = raw as Record<string, unknown>;
    if (typeof f.path !== 'string') throw new Error('文件清单缺少路径');
    const name = validateZipPath(f.path);
    if (f.directory === true || name.endsWith('/')) continue;
    if (!Number.isSafeInteger(f.bytes) || (f.bytes as number) < 0 || typeof f.sha256 !== 'string' || !/^[a-f\d]{64}$/i.test(f.sha256)) throw new Error(`文件清单校验字段无效：${name}`);
    const key = normalizeZipKey(name);
    if (out.has(key)) throw new Error(`文件清单存在大小写冲突：${name}`);
    out.set(key, { path: name, bytes: f.bytes as number, sha256: f.sha256 });
  }
  if (!out.size) throw new Error('文件清单为空');
  return out;
}
function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => yauzl.open(file, { lazyEntries: true, autoClose: false, validateEntrySizes: true }, (e, z) => e ? reject(e) : resolve(z!)));
}
function nextEntry(zip: yauzl.ZipFile): Promise<yauzl.Entry | null> {
  return new Promise((resolve, reject) => {
    const onEntry = (e: yauzl.Entry) => { cleanup(); resolve(e); };
    const onEnd = () => { cleanup(); resolve(null); };
    const onError = (e: Error) => { cleanup(); reject(e); };
    const cleanup = () => { zip.off('entry', onEntry); zip.off('end', onEnd); zip.off('error', onError); };
    zip.once('entry', onEntry); zip.once('end', onEnd); zip.once('error', onError); zip.readEntry();
  });
}
function entryStream(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) => zip.openReadStream(entry, (e, s) => e ? reject(e) : resolve(s!)));
}
type ExtractedArchive = { zipPrefix: string; files: PreparedFile[] };

export async function extractArchive(zipPath: string, destination: string, prepared: Pick<Prepared, 'folderName'> & Partial<Pick<Prepared, 'bytes'>>, signal?: AbortSignal, gate?: DownloadPause): Promise<ExtractedArchive> {
  const seen = new Map<string, 'file' | 'directory'>(), spelling = new Map<string, string>();
  const wrapper = `${prepared.folderName}/`, files: PreparedFile[] = [];
  const maxBytes = prepared.bytes === undefined
    ? Math.min(deliverySizeLimit, await availableArchiveBytes(path.dirname(destination)))
    : Math.max(prepared.bytes * 1.05 + 1_000_000, deliverySizeLimit);
  const zip = await openZip(zipPath); let count = 0, total = 0, wrapped = true;
  try {
    while (true) {
      if (gate?.paused) await gate.wait(signal);
      if (signal?.aborted) throw new Error('任务已取消');
      const entry = await nextEntry(zip); if (!entry) break;
      count++; if (count > 100000) throw new Error('ZIP 文件数量异常');
      const name = validateZipPath(entry.fileName), isDir = name.endsWith('/');
      wrapped &&= name.startsWith(wrapper);
      const key = normalizeZipKey(name), parts = key.split('/'), originalParts = name.replace(/\/$/, '').split('/');
      for (let i = 1; i < parts.length; i++) {
        const ancestor = parts.slice(0, i).join('/'), original = originalParts.slice(0, i).join('/');
        if (seen.get(ancestor) === 'file') throw new Error(`ZIP 路径类型冲突：${name}`);
        if (spelling.has(ancestor) && spelling.get(ancestor) !== original) throw new Error(`ZIP 存在大小写冲突：${name}`);
        spelling.set(ancestor, original);
        if (!seen.has(ancestor)) seen.set(ancestor, 'directory');
      }
      if (spelling.has(key) && spelling.get(key) !== name.replace(/\/$/, '')) throw new Error(`ZIP 存在大小写冲突：${name}`);
      spelling.set(key, name.replace(/\/$/, ''));
      if (seen.has(key) && (seen.get(key) !== 'directory' || !isDir)) throw new Error(`ZIP 存在重复或大小写冲突：${name}`);
      seen.set(key, isDir ? 'directory' : 'file');
      const mode = entry.externalFileAttributes >>> 16;
      if ((mode & 0o170000) === 0o120000) throw new Error(`ZIP 含符号链接：${name}`);
      if ((mode & 0o170000) !== 0 && (mode & 0o170000) !== 0o100000 && (mode & 0o170000) !== 0o040000) throw new Error(`ZIP 含特殊文件：${name}`);
      const output = path.join(destination, ...name.replace(/\/$/, '').split('/'));
      if (output.length > 240) throw new Error(`归档路径过长：${name}`);
      if (isDir) { await fsp.mkdir(output, { recursive: true }); continue; }
      if (entry.uncompressedSize > 2_000_000_000 || (entry.compressedSize > 0 && entry.uncompressedSize / entry.compressedSize > 1000)) throw new Error(`ZIP 文件异常膨胀：${name}`);
      total += entry.uncompressedSize;
      if (total > maxBytes) throw new Error('ZIP 总解压量超出可用空间或允许的上限');
      await fsp.mkdir(path.dirname(output), { recursive: true });
      const h = crypto.createHash('sha256'); let bytes = 0, crc = 0;
      const meter = byteMeter(gate, signal, chunk => {
        bytes += chunk.length; if (bytes > entry.uncompressedSize) throw new Error(`文件内容超出 ZIP 所记录的大小：${name}`);
        h.update(chunk); crc = crc32(chunk, crc);
      });
      await pipeline(await entryStream(zip, entry), meter, fs.createWriteStream(output, { flags: 'wx' }), { signal });
      if (bytes !== entry.uncompressedSize) throw new Error(`文件与 ZIP 所记录的大小不一致：${name}`);
      if (crc !== entry.crc32) throw new Error(`ZIP 文件的 CRC-32 校验失败：${name}`);
      files.push({ path: name, bytes, sha256: h.digest('hex') });
    }
    if (!files.length) throw new Error('ZIP 不含文件');
    if (wrapped) for (const file of files) file.path = file.path.slice(wrapper.length);
    return { zipPrefix: wrapped ? wrapper : '', files };
  } finally { zip.close(); }
}
async function availableArchiveBytes(root: string): Promise<number> {
  const stat = await fsp.statfs(root);
  return Math.floor(Number(stat.bavail) * Number(stat.bsize) / 1.15);
}

export async function ensureSpace(root: string, needed: number) {
  if (await availableArchiveBytes(root) < needed) throw new Error('磁盘剩余空间不足，无法下载并解压');
}
export async function verifyContentFiles(base: string, files: unknown[], prefix = ''): Promise<void> {
  const manifest = expectedFiles(files);
  const realBase = await fsp.realpath(base);
  const safePrefix = prefix ? validateZipPath(prefix) : '';
  for (const file of manifest.values()) {
    const target = path.join(base, ...safePrefix.split('/').filter(Boolean), ...file.path.split('/'));
    const stat = await fsp.lstat(target);
    if (!stat.isFile() || stat.isSymbolicLink() || !insideRoot(await fsp.realpath(target), realBase)) throw new Error(`归档文件不安全：${file.path}`);
    const result = await hashFile(target);
    if (result.bytes !== file.bytes || result.sha256.toLowerCase() !== file.sha256.toLowerCase()) throw new Error(`归档文件校验失败：${file.path}`);
  }
}
export async function verifyInstalled(folder: string, expectedSha: string, expectedBytes: number) {
  const data = JSON.parse(await fsp.readFile(path.join(folder, '归档元数据.json'), 'utf8')) as { schema?: number; files?: unknown[]; zipPrefix?: string; retainZip?: boolean; archiveSha256?: string; archiveBytes?: number };
  if (!Array.isArray(data.files)) throw new Error('归档元数据缺少文件清单');
  if (data.archiveSha256?.toLowerCase() !== expectedSha.toLowerCase() || data.archiveBytes !== expectedBytes) throw new Error('归档元数据与本地记录不一致');
  if (data.schema !== 2 || data.retainZip) {
    const zip = await hashFile(path.join(folder, '原包.zip'));
    if (zip.bytes !== expectedBytes || zip.sha256.toLowerCase() !== expectedSha.toLowerCase()) throw new Error('原包 ZIP 校验失败');
  }
  if (data.schema === 2) await verifyContentFiles(folder, data.files);
  else await verifyContentFiles(path.join(folder, '原始目录'), data.files, data.zipPrefix);
  return { schema: data.schema, files: data.files, zipPrefix: data.zipPrefix };
}
export async function publishArchive(root: string, group: Group, prepared: ArchiveMetadata, staging: string, { zipPrefix, files }: ExtractedArchive,
  retainZip: boolean, previous?: ArchiveRecord): Promise<{ path: string; adopted: boolean; pendingCleanup?: string }> {
  const content = zipPrefix ? path.join(staging, '原始目录', ...validateZipPath(zipPrefix).split('/').filter(Boolean)) : path.join(staging, '原始目录');
  const metadata = JSON.stringify({ schema: 2, taskId: group.taskId, platform: group.platform, title: group.title,
    producer: group.producer || group.owner, versionKey: prepared.versionKey, preparedId: prepared.id,
    folderName: prepared.folderName, source: prepared.source, archiveBytes: prepared.archiveBytes, archiveSha256: prepared.archiveSha256,
    fileCount: files.length, files, retainZip, archivedAt: new Date().toISOString() }, null, 2);
  if ((await fsp.readdir(content)).some(name => name.toLocaleLowerCase() === '归档元数据.json' || name.toLocaleLowerCase() === '原包.zip'))
    throw new Error('平台原始文件与工具元数据或原包文件名冲突');
  const previousPath = previous && path.resolve(previous.path);
  const replacePrevious = previous && previousPath && previous.taskId === group.taskId && previous.platform === group.platform
    && !!path.relative(root, previousPath) && insideRoot(previousPath, root);
  const defaultPath = path.join(root, archiveRelative(group, prepared));
  let final = replacePrevious ? previousPath : defaultPath;
  if (replacePrevious) {
    const realRoot = await fsp.realpath(root);
    const realPrevious = await fsp.realpath(final).catch(e => { if (e.code !== 'ENOENT') throw e; return undefined; });
    if (!realPrevious) final = defaultPath;
    else if (!path.relative(realRoot, realPrevious) || !insideRoot(realPrevious, realRoot)) throw new Error('原归档目录超出归档根目录');
  }
  if (final.length > 225) throw new Error('归档根目录过深，最终路径会超过 Windows 安全长度');
  await fsp.mkdir(path.dirname(final), { recursive: true });
  let existing = false;
  try { existing = (await fsp.lstat(final)).isDirectory(); if (!existing) throw new Error('目标路径已存在且不是文件夹'); }
  catch (e: any) { if (e.code !== 'ENOENT') throw e; }
  let replace = existing && replacePrevious && final === previousPath, untracked = false;
  if (existing) {
    if (!replace) {
      try {
        const old = JSON.parse(await fsp.readFile(path.join(final, '归档元数据.json'), 'utf8')) as { preparedId?: string; versionKey?: string; taskId?: string; platform?: string };
        replace = old.preparedId === prepared.id && old.versionKey === prepared.versionKey && old.taskId === group.taskId && old.platform === group.platform;
      } catch (e: any) { if (e.code !== 'ENOENT') throw e; untracked = true; }
    }
    if (untracked) {
      let copiedZip = false;
      try {
        await verifyContentFiles(final, files);
        if (retainZip) {
          await fsp.copyFile(path.join(staging, '原包.zip'), path.join(final, '原包.zip'), fs.constants.COPYFILE_EXCL);
          copiedZip = true;
        }
        const tempMeta = path.join(final, `.归档元数据-${crypto.randomUUID()}.tmp`);
        await fsp.writeFile(tempMeta, metadata, 'utf8'); await fsp.rename(tempMeta, path.join(final, '归档元数据.json'));
        return { path: final, adopted: true };
      } catch {
        if (copiedZip) await fsp.rm(path.join(final, '原包.zip'), { force: true });
      }
    }
    if (!replace) {
      const base = final + `-${safeSegment(prepared.id, 18)}`;
      final = base;
      for (let i = 2; await fsp.lstat(final).then(() => true, e => { if (e.code === 'ENOENT') return false; throw e; }); i++) final = `${base}-${i}`;
    }
  }
  if (final.length > 225) throw new Error('归档目录名称过长，无法安全保存新版本');
  await fsp.writeFile(path.join(content, '归档元数据.json'), metadata, 'utf8');
  if (retainZip) await fsp.rename(path.join(staging, '原包.zip'), path.join(content, '原包.zip'));
  let backup = '';
  try {
    if (replace) {
      const backupPath = path.join(path.dirname(staging), `.old-${crypto.randomUUID()}`);
      await fsp.rename(final, backupPath);
      backup = backupPath;
    }
    await fsp.rename(content, final);
  } catch (e) {
    if (backup) await fsp.rename(backup, final).catch(() => { throw new Error(`新归档写入失败，旧包保存在 ${backup}`, { cause: e }); });
    throw e;
  }
  if (backup) {
    try { await fsp.rm(backup, { recursive: true, force: true, maxRetries: 3 }); }
    catch { return { path: final, adopted: false, pendingCleanup: backup }; }
  }
  return { path: final, adopted: false };
}
