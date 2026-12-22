import { expect, it } from 'vitest';
import { createServer, type ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { downloadArchive } from './archive';
import { byteMeter, DownloadPause } from './download-pause';
import { canEnqueue } from '../shared/types';
import { jobProgress } from '../renderer/task-status';

it('holds both HTTP downloads, retains their partial files and resumes without a new request', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pause-'));
  const gate = new DownloadPause();
  const abort = new AbortController();
  const first = Buffer.alloc(2048, 1), last = Buffer.alloc(256 * 1024, 2);
  const body = Buffer.concat([first, last]);
  const responses: ServerResponse[] = [];
  const server = createServer((_, res) => {
    responses.push(res);
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': body.length });
    res.write(first);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('missing port');
  const settings = { serviceUrl: 'http://127.0.0.1:' + address.port, pinnedFingerprint: '', searchRoots: [], archiveRoot: dir, retainZip: true };
  const prepared = { taskId: '1', title: 'test', platform: 'xiaomi' as const, folderName: 'test', id: 't', versionKey: 'v',
    files: [], bytes: 0, archiveBytes: body.length, archiveSha256: createHash('sha256').update(body).digest('hex'),
    downloadUrl: '/api/component-tests/web/download' };
  const files = ['a', 'b'].map(id => join(dir, id));
  const progress = [0, 0];
  const transfers = files.map((file, i) => downloadArchive(settings, prepared, file, abort.signal, bytes => {
    progress[i] = bytes;
    if (progress.every(value => value === first.length)) gate.set(true);
  }, gate));
  try {
    await expect.poll(() => gate.paused).toBe(true);
    for (const response of responses) response.end(last);
    await delay(100);
    expect(progress).toEqual([first.length, first.length]);
    for (const file of files) expect(await readFile(file)).toEqual(first);
    gate.set(false);
    await Promise.all(transfers);
    expect(progress).toEqual([body.length, body.length]);
    expect(responses).toHaveLength(2);
    for (const file of files) expect((await readFile(file)).equals(body)).toBe(true);
  } finally {
    abort.abort();
    await Promise.allSettled(transfers);
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it('cancels a suspended worker and honors rapid pause/resume/pause', async () => {
  const gate = new DownloadPause(), abort = new AbortController();
  gate.set(true);
  const worker = gate.wait(abort.signal);
  gate.set(false);
  gate.set(true);
  await delay(0);
  abort.abort();
  await expect(worker).rejects.toMatchObject({ name: 'AbortError' });
  gate.set(false);
  await gate.wait();
});

it('does not report stale progress after a paused stream is destroyed', async () => {
  const gate = new DownloadPause();
  gate.set(true);
  let bytes = 0;
  const meter = byteMeter(gate, undefined, chunk => { bytes += chunk.length; });
  meter.write(Buffer.alloc(256));
  meter.destroy();
  gate.set(false);
  await delay(0);
  expect(bytes).toBe(0);
});

it('keeps the percentage visible without allowing a duplicate download', () => {
  const job = { status: 'paused', received: 68, total: 100, stage: '已暂停 · 下载并校验 ZIP' } as Parameters<typeof jobProgress>[0];
  expect(jobProgress(job)).toEqual({ label: '已暂停', percent: 68 });
  expect(canEnqueue(job)).toBe(false);
});
