import { app, BrowserWindow, dialog, ipcMain, shell, Menu, nativeImage, protocol } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DownloadPause } from './download-pause';
import { Storage } from './storage';
import { FolderIndex } from './search';
import { downloadArchive, downloadDeliveryArchive, ensureSpace, extractArchive, publishArchive, verifyInstalled } from './archive';
import { getListing, prepareArchive, probeCertificate, serviceOrigin } from './network';
import { insideRoot } from './paths';
import { ArchiveRecord, Group, HuaweiUploadJob, Job, Listing, Settings, Snapshot, canEnqueue, canRestartHuaweiUpload, groupKey, isImportPreference, parseRadiusMode, validGroup, workKey } from '../shared/types';
import { coverScheme } from '../shared/covers';
import { coverResponse } from './covers';
import { hwtImportPath, readHuaweiArchive, readHuaweiSource } from './huawei-source';
import { ThemeStudioBrowser, huaweiTitle, importHuaweiCards, parseHuaweiProjectUrl } from './huawei-browser';
import { prepareHuaweiCards } from './huawei-radius';
import { listHuaweiBrowsers, resolveHuaweiBrowser } from './huawei-browser-paths';
import { archiveRecycleTarget, findMissingArchives } from './archive-lifecycle';
import { freshHuaweiUpload, resolveHuaweiImport } from './huawei-upload-job';
import { hideCompleted, canCancelUpload } from './task-history';
import {describeWork} from './desktop/activity';
import { Desktop } from './desktop/desktop';
import { mkdirSync } from 'node:fs';
import os from 'node:os';

// Packaged Ordia starts fresh in 5.3. Never import a legacy queue on startup.
// Keep this location stable across later updates so new records persist.
const isolated=!!process.env.DESKTOP_TEST_HOME;
const home=process.env.DESKTOP_TEST_HOME || path.resolve(app.isPackaged?path.dirname(process.execPath):app.getAppPath(),
  app.isPackaged?'../DesktopData/Ordia':'desktop-data',os.userInfo().username);
for(const sub of ['session','logs','crashes'])mkdirSync(path.join(home,sub),{recursive:true});
app.setPath('userData',home);
app.setPath('sessionData',path.join(home,'session'));
app.setAppLogsPath(path.join(home,'logs'));
app.setPath('crashDumps',path.join(home,'crashes'));
let desktop:Desktop|undefined;
if(!app.requestSingleInstanceLock())app.exit();
app.on('second-instance',()=>desktop?.showWork());

protocol.registerSchemesAsPrivileged([{ scheme: coverScheme, privileges: { standard: true, secure: true } }]);

let window: BrowserWindow | null = null;
const db = new Storage(path.join(app.getPath('userData'), 'archive-state.json'));
const index = new FolderIndex(() => [db.data.settings.archiveRoot, ...db.data.settings.searchRoots], () => db.data.archives);
let listing: Listing | null = null;
let listError = '';
const downloads = new DownloadPause();
const publishing = new Set<Job>();
let running = 0;
const huaweiBrowser = new ThemeStudioBrowser();
const preparingUploads = new Set<string>();
let runningUpload: HuaweiUploadJob | undefined;
let quitting = false;
let recentProbe: { host: string; fingerprint: string; time: number } | null = null;
const controllers = new Map<string, AbortController>();
const deletingArchiveWorks = new Set<string>();
let archiveReconciliation: Promise<void> | undefined;
let lastEmit = 0;
function snapshot(): Snapshot & { listing: Listing | null; listError: string } {
  // Keep the worker's running status in storage so restart recovery still requeues it.
  const queuePaused = downloads.paused;
  const jobs = queuePaused ? db.data.jobs.map(job => job.status === 'running' && !publishing.has(job)
    ? { ...job, status: 'paused' as const, stage: '已暂停 · ' + job.stage } : job) : db.data.jobs;
  return { settings: db.data.settings, jobs, uploads: db.data.uploads, archives: db.data.archives, folders: index.folders, indexState: index.state, queuePaused, listing, listError };
}
function emit(force = false) {
  if (!force && Date.now() - lastEmit < 180) return;
  lastEmit = Date.now(); const state=snapshot(); if(window?.isVisible()&&!window.isMinimized())window.webContents.send('app:state',state);
  desktop?.updateTasks(state);
}

function archiveRoots() {
  return [db.data.settings.archiveRoot, ...db.data.settings.searchRoots];
}

function archiveBusy(archive: ArchiveRecord) {
  const key = workKey(archive);
  return deletingArchiveWorks.has(key) || controllers.has(key) || (runningUpload && workKey(runningUpload.group) === key);
}

async function forgetArchives(records: ArchiveRecord[], removeQueued = false) {
  if (!records.length) return;
  const removed = new Set(records);
  const keys = new Set(records.map(record => record.key));
  db.data.archives = db.data.archives.filter(record => !removed.has(record));
  db.data.jobs = db.data.jobs.filter(job => !keys.has(job.key)
    || (job.status !== 'done' && !(removeQueued && job.status === 'queued')));
  for (const job of db.data.jobs) {
    if (keys.has(job.key)) job.archivePath = undefined;
  }
  index.removeArchives(records.map(record => record.path));
  await db.save();
  emit(true);
}

function reconcileArchives() {
  if (!archiveReconciliation) {
    archiveReconciliation = (async () => {
      const candidates = db.data.archives.filter(record => !archiveBusy(record));
      const missing = await findMissingArchives(candidates, archiveRoots());
      await forgetArchives(missing.filter(record => db.data.archives.includes(record) && !archiveBusy(record)));
    })().finally(() => { archiveReconciliation = undefined; });
  }
  return archiveReconciliation;
}

async function deleteArchive(key: string) {
  const archive = db.data.archives.find(record => record.key === key);
  if (!archive) return false;
  if (archiveBusy(archive)) throw new Error('此作品正在下载或上传，请在当前任务结束后删除归档');
  const work = workKey(archive);
  deletingArchiveWorks.add(work);
  try {
    const folder = await archiveRecycleTarget(archive.path, archiveRoots());
    if (folder) await shell.trashItem(folder).catch(error => {
      throw new Error('无法将归档移到回收站，请检查目录是否被占用或所在磁盘是否支持回收站', { cause: error });
    });
    await forgetArchives([archive], true);
    return !!folder;
  } finally {
    deletingArchiveWorks.delete(work);
    pump();
  }
}

function friendlyError(error: unknown): string {
  const message = String((error as any)?.message || error);
  if (/wrong.version.number/i.test(message)) return '无法建立 HTTPS 连接。若浏览器使用 HTTP 打开工作台，请在设置中将服务地址改为 http:// 后保存。';
  if (/UNABLE_TO_VERIFY|unable to verify|self.signed|CERT_HAS_EXPIRED/i.test(message)) return '服务端证书链未受系统信任。请在设置中读取证书，并通过管理员独立核对指纹后固定。';
  if (/ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|socket hang up/i.test(message)) return '无法连接服务端，请检查网络、服务地址或稍后重试。';
  if (/ENOSPC/i.test(message)) return '磁盘空间不足，请清理空间或更换归档根目录。';
  return message;
}
async function update(job: Job, status: Job['status'], stage: string, error?: string) {
  job.status = status; job.stage = stage; job.error = error; job.updatedAt = new Date().toISOString();
  await db.save(); emit(true);
}
async function existingValid(job: Job): Promise<boolean> {
  const record = db.data.archives.find(a => a.key === job.key);
  if (!record) return false;
  try {
    await verifyInstalled(record.path, record.sha256, record.archiveBytes);
    return true;
  } catch { return false; }
}
async function latestGroup(settings: Settings, group: Group): Promise<Group> {
  const current = await readWorkbench(settings,false);
  const choices = current.groups.filter(g => workKey(g) === workKey(group));
  const match = choices.find(g => groupKey(g) === groupKey(group)) ?? choices[0];
  if (!match) throw new Error('工作台已无此作品的对应平台');
  return match;
}
async function runJob(job: Job) {
  const target = workKey(job.group);
  running++; const abort = new AbortController(); controllers.set(target, abort);
  let staging = '';
  try {
    const settings = { ...db.data.settings }, { archiveRoot: root, retainZip: keepZip } = settings;
    if (!root) throw new Error('请先选择归档根目录');
    const valid = !job.force && await existingValid(job);
    await downloads.wait(abort.signal);
    if (valid) {
      const record = db.data.archives.find(a => a.key === job.key)!;
      job.archivePath = record.path; job.progress = 1; await update(job, 'done', '已有校验通过的归档，已跳过'); return;
    }
    await update(job, 'running', '准备完整平台 ZIP');
    await downloads.wait(abort.signal);
    const selected = job.force ? await latestGroup(settings, job.group) : job.group;
    await downloads.wait(abort.signal);
    const { group, prepared } = await prepareArchive(settings, selected, () => latestGroup(settings, selected));
    const key = groupKey(group);
    await downloads.wait(abort.signal);
    if (prepared) await ensureSpace(root, prepared.archiveBytes + prepared.bytes);
    staging = path.join(root, '.archive-staging', crypto.randomUUID());
    await fs.mkdir(staging, { recursive: true });
    job.received = 0;
    job.total = prepared?.archiveBytes ?? 0;
    await update(job, 'running', prepared ? '下载并校验 ZIP' : '下载工作台网页原包');
    const zip = path.join(staging, '原包.zip');
    const trackDownload = (bytes: number, total: number) => {
      job.received = bytes; job.total = total;
      job.progress = total ? Math.min(0.72, bytes / total * 0.72) : 0;
      emit();
    };
    const archive = prepared
      ? await downloadArchive(settings, prepared, zip, abort.signal, trackDownload, downloads)
      : await downloadDeliveryArchive(settings, group, zip, abort.signal, trackDownload, downloads);
    await downloads.wait(abort.signal);
    await update(job, 'running', '检查 ZIP 并逐文件解压');
    const extracted = await extractArchive(zip, path.join(staging, '原始目录'), archive, abort.signal, downloads);
    await downloads.wait(abort.signal);
    // Never interrupt replacement of an existing archive halfway through.
    publishing.add(job);
    job.stage = '写入归档'; job.progress = 0.94; emit(true);
    const previous = job.force ? db.data.archives.slice().reverse().filter(a => workKey(a) === target
      && path.relative(root, a.path) && insideRoot(a.path, root)) : [];
    const replacement = previous.find(a => a.key === key) ?? previous.find(a => a.key === job.key) ?? previous[0];
    const published = await publishArchive(root, group, archive, staging, extracted, keepZip, replacement);
    const final = published.path;
    const replacedKey = replacement && published.path === path.resolve(replacement.path) ? replacement.key : undefined;
    db.data.archives = db.data.archives.filter(a => a.key !== key && a.key !== replacedKey);
    db.data.archives.push({ key, taskId: group.taskId, platform: group.platform,
      versionKey: archive.versionKey, preparedId: archive.id, path: final,
      archiveBytes: archive.archiveBytes, sha256: archive.archiveSha256, retainZip: keepZip, folderName: archive.folderName,
      verifiedAt: new Date().toISOString() });
    await index.addArchive(final, root);
    db.data.jobs = db.data.jobs.filter(j => j === job || (j.key !== key && j.key !== replacedKey));
    job.key = key; job.group = group;
    job.archivePath = final; job.progress = 1; job.force = false;
    const completedStage = prepared ? '归档完成并校验通过' : '网页原包归档完成并通过本地校验';
    await update(job, 'done', published.adopted ? '现有平台目录校验通过，已关联归档' : completedStage,
      published.pendingCleanup && `旧包临时备份未能删除：${published.pendingCleanup}`);
  } catch (e: any) {
    const message = friendlyError(e);
    await update(job, 'failed', '归档失败', message);
    if (message.includes('版本已变化')) { await refreshList().catch(() => {}); }
  } finally {
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    publishing.delete(job);
    controllers.delete(target); running--; pump();
  }
}
function pump() {
  if (quitting || downloads.paused || !db.data.settings.archiveRoot) return;
  while (running < 2) {
    const job = db.data.jobs.find(j => j.status === 'queued' && !controllers.has(workKey(j.group))
      && !deletingArchiveWorks.has(workKey(j.group))
      && (!runningUpload || workKey(runningUpload.group) !== workKey(j.group)));
    if (!job) break;
    job.status = 'running'; void runJob(job);
  }
  if (runningUpload) return;
  const upload = db.data.uploads.find(job => job.status === 'queued' && !preparingUploads.has(job.key)
    && !controllers.has(workKey(job.group)) && !deletingArchiveWorks.has(workKey(job.group))
    && !db.data.jobs.some(download => download.key === job.key && ['queued', 'running'].includes(download.status)));
  if (upload) {
    runningUpload = upload;
    void runHuaweiUpload(upload);
  }
}

async function setUpload(job: HuaweiUploadJob, status: HuaweiUploadJob['status'], stage: string, error?: string) {
  Object.assign(job, { status, stage, error, updatedAt: new Date().toISOString() });
  await db.save();
  emit(true);
}

async function runHuaweiUpload(job: HuaweiUploadJob) {
  try {
    const archive = db.data.archives.find(record => record.key === job.key);
    if (!archive) {
      throw new Error(db.data.jobs.find(download => download.key === job.key)?.error
        || '没有可用的同版本归档，请重新下载后重试');
    }
    if (job.archiveSha256 && job.archiveSha256 !== archive.sha256) throw new Error('归档内容已变更，请核对要导入的作品版本');
    if (job.createPending && !job.projectId) throw new Error('无法确认此前是否已创建华为作品');

    await setUpload(job, 'running', '检查华为归档');
    const contents = await readHuaweiArchive(archive);
    job.archiveSha256 = archive.sha256;
    resolveHuaweiImport(job, contents.hwtFiles);
    if (!job.importMethod && !job.projectId && contents.hwtFiles.length) {
      await setUpload(job, 'waiting-method', contents.hwtFiles.length > 1 ? '检测到多个 HWT，请选择文件或新建卡片' : '归档包含 HWT，请选择导入方式');
      return;
    }
    const hwt = job.importMethod === 'hwt';
    const hwtPath = hwt && !job.projectId ? hwtImportPath(contents, job.hwtFile) : undefined;
    const source = hwt ? undefined : await readHuaweiSource(contents);
    const workTitle = huaweiTitle(job.group.title);
    const title = job.projectId ? job.title ?? workTitle : workTitle;
    const profileRoot = job.profileRoot ?? db.data.settings.archiveRoot;
    if (!profileRoot) throw new Error('请先选择归档根目录');
    await setUpload(job, 'running', '打开华为 Theme Studio');
    const browser = await resolveHuaweiBrowser(db.data.settings.huaweiBrowserPath);
    if (!hwt) job.title = title;
    Object.assign(job, { profileRoot, browserPath: browser.executablePath });
    await db.save();
    const page = await huaweiBrowser.waitForLogin(await huaweiBrowser.open(profileRoot, browser),
      () => setUpload(job, 'waiting-login', '请在浏览器登录华为账号，登录后自动继续'));
    const isNew = !job.projectId;
    const checkpoint = async (pending: boolean, id?: string) => {
      job.createPending = pending;
      if (id) job.projectId = id;
      await db.save();
      emit(true);
    };
    if (!source) {
      await setUpload(job, 'running', '导入 HWT 作品');
      if (hwtPath) {
        const result = await huaweiBrowser.importHwt(page, hwtPath, checkpoint,
          () => setUpload(job, 'waiting-confirm', '请在 Theme Studio 确认 HWT 导入提示'));
        job.title = result.title;
      } else if (job.projectId) {
        const project = await huaweiBrowser.enterProject(page, job.projectId, job.title).catch(error => {
          if (job.manuallyLinked) {
            job.projectId = undefined;
            job.createPending = true;
            job.manuallyLinked = false;
          }
          throw error;
        });
        job.title = (await project.locator('.top-bar .project-title').textContent())?.trim();
      }
      job.manuallyLinked = false;
      await setUpload(job, 'done', 'HWT 已导入并打开华为作品');
      return;
    }
    await setUpload(job, 'running', '校验卡片并确定圆角设置');
    const radius = await prepareHuaweiCards(page, source, parseRadiusMode(job.radiusMode), bytes => {
      const image = nativeImage.createFromBuffer(bytes);
      return image.isEmpty() ? Buffer.alloc(0) : image.toBitmap();
    });
    if (isNew) {
      await setUpload(job, 'running', '新建华为百变卡片作品');
      await huaweiBrowser.createProject(page, title, source, checkpoint);
    }
    const id = job.projectId;
    if (!id) throw new Error('未取得华为作品编号');
    await setUpload(job, 'running', '打开作品并设置卡片规格');
    const project = await huaweiBrowser.enterProject(page, id, title, isNew).catch(error => {
      if (job.manuallyLinked) {
        job.projectId = undefined;
        job.createPending = true;
        job.manuallyLinked = false;
      }
      throw error;
    });
    job.manuallyLinked = false;
    const assertProject = () => {
      if (parseHuaweiProjectUrl(project.url()) !== id) throw new Error('浏览器已离开目标作品，可重试继续');
    };
    await importHuaweiCards(project, source, workTitle, isNew ? undefined : title, radius.clip,
      stage => setUpload(job, 'running', stage), assertProject);
    await setUpload(job, 'done', `已核对 ${source.cards.length} 张卡片并保存至云端 · ${radius.clip ? '裁剪圆角' : '不裁剪圆角'}（${radius.reason}）`);
  } catch (error) {
    const requiresReview = job.createPending && !job.projectId;
    const shortMessage = friendlyError(error).split('\n')[0].slice(0, 350);
    await setUpload(job, requiresReview ? 'needs-review' : 'failed',
      requiresReview ? (job.importMethod === 'hwt' ? '请核对 HWT 是否已导入' : '请核对华为作品是否已创建') : `${job.stage}未完成`, shortMessage);
  } finally {
    runningUpload = undefined;
    pump();
  }
}

async function queueHuaweiUpload(upload: HuaweiUploadJob) {
  if (preparingUploads.has(upload.key)) return;
  preparingUploads.add(upload.key);
  try {
    await setUpload(upload, 'queued', '等待归档和校验');
    await reconcileArchives();
    if (upload.status === 'queued' && !db.data.archives.some(record => record.key === upload.key)) await enqueue([upload.group]);
  } catch (error) {
    if (upload.status !== 'cancelled') await setUpload(upload, 'failed', '未能准备归档', friendlyError(error));
  } finally {
    preparingUploads.delete(upload.key);
    pump();
  }
}

function uploadByKey(value: unknown) {
  const key = requireString(value, '上传任务标识');
  const upload = db.data.uploads.find(job => job.key === key);
  if (!upload) throw new Error('未找到华为上传任务');
  return upload;
}
// Share in-flight requests so a delayed background response cannot overwrite a refresh.
let syncRequest:{key:string;foreground:boolean;promise:Promise<Listing>}|undefined;
let lastCheck=0;
function readWorkbench(settings:Settings,background:boolean){
  const key=JSON.stringify([settings.serviceUrl,settings.pinnedFingerprint]);
  if(syncRequest?.key===key){
    if(!background)syncRequest.foreground=true;
    return syncRequest.promise;
  }
  const request={key,foreground:!background,promise:getListing(settings,AbortSignal.timeout(background?30000:60000))};
  const valid=()=>!quitting&&syncRequest===request&&settings.serviceUrl===db.data.settings.serviceUrl
    &&settings.pinnedFingerprint===db.data.settings.pinnedFingerprint;
  syncRequest=request;
  request.promise=request.promise.then(next=>{
    if(valid()){
      const changed=desktop?.feedbackUpdate(settings.serviceUrl,next);
      // Avoid reloading all workbench artwork on idle checks.
      if(changed||request.foreground||!listing||listError){
        listing=next;listError='';emit(true);
      }
    }
    return next;
  },error=>{
    if(valid()){
      desktop?.feedbackUpdate(settings.serviceUrl);
      if(request.foreground){
        listError=`无法连接工作台：${friendlyError(error)} 本地查找仍可使用。`;
        emit(true);
      }
    }
    throw error;
  }).finally(()=>{
    if(syncRequest===request){syncRequest=undefined;lastCheck=Date.now();}
  });
  return request.promise;
}
async function refreshList() {
  await reconcileArchives();
  await readWorkbench({...db.data.settings},false).catch(()=>{});
  return { listing, listError };
}
function requireString(v: unknown, label: string, max = 2048): string {
  if (typeof v !== 'string' || !v || v.length > max) throw new Error(`${label}无效`);
  return v;
}
function validatedGroup(arg: unknown, currentVersion = true): Group {
  if (!validGroup(arg)) throw new Error('作品参数无效');
  const g = listing?.groups.find(x => groupKey(x) === groupKey(arg))
    ?? (currentVersion ? undefined : listing?.groups.find(x => workKey(x) === workKey(arg)));
  if (!g) throw new Error('作品列表已变化，请刷新后重试');
  return g;
}
async function enqueue(groups: Group[], force = false) {
  if (!db.data.settings.archiveRoot) throw new Error('请先选择归档根目录');
  let added = 0;
  for (const group of groups) {
    const key = groupKey(group);
    const existing = db.data.jobs.find(j => j.key === key);
    if (existing?.status === 'done' && !(await existingValid(existing))) {
      existing.status = 'failed'; existing.stage = '归档目录已移动或缺失';
      db.data.archives = db.data.archives.filter(a => a.key !== key);
    }
    if (!canEnqueue(existing)) continue;
    if (existing) db.data.jobs = db.data.jobs.filter(j => j !== existing);
    const now = new Date().toISOString();
    db.data.jobs.unshift({ key, group, status: 'queued', stage: '等待开始', progress: 0, received: 0, total: 0, force, createdAt: now, updatedAt: now });
    added++;
  }
  await db.save(); emit(true); pump(); return added;
}
async function chooseDirectory(): Promise<string | null> {
  const result = await dialog.showOpenDialog(window!, { properties: ['openDirectory', 'createDirectory'] });
  return result.canceled ? null : result.filePaths[0];
}
async function openFolder(value: unknown) {
  const target = requireString(value, '文件夹路径', 4096);
  const real = await fs.realpath(target).catch(async () => {
    await reconcileArchives();
    throw new Error('文件夹不存在，可能已移动或删除');
  });
  if (!(await fs.stat(real)).isDirectory()) throw new Error('目标不是文件夹');
  const roots = archiveRoots().filter(Boolean);
  let allowed = false;
  for (const root of roots) {
    const resolved = await fs.realpath(root).catch(() => '');
    if (resolved && insideRoot(real, resolved)) { allowed = true; break; }
  }
  if (!allowed) throw new Error('该目录不在已配置的搜索根目录内');
  const error = await shell.openPath(real);
  if (error) throw new Error(`无法打开资源管理器：${error}`);
}

async function saveHuaweiBrowserPath(executablePath: string) {
  db.data.settings.huaweiBrowserPath = executablePath;
  await db.save();
  emit(true);
  return executablePath;
}

function registerIpc() {
  ipcMain.handle('app:call', async (event, method: unknown, arg: unknown) => {
    if (event.sender !== window?.webContents || typeof method !== 'string') throw new Error('调用来源无效');
    switch (method) {
      case 'reportWork':{
        const group=listing?.groups.find(g=>g.title===arg);
        if(!group)throw Error('请刷新工作台作品列表');
        return desktop?.chooseWork(describeWork(group,db.data.settings.serviceUrl));
      }
      case 'desktop': return desktop?.showPanel(arg==='settings'?'settings':arg==='history'?'history':'shelf');
      case 'stashArchive': {
        const record=db.data.archives.find(a=>a.path===arg);
        if(!record)throw new Error('未找到归档');
        await desktop?.addFiles([record.path]);return;
      }
      case 'snapshot': return snapshot();
      case 'refresh': return refreshList();
      case 'probe': {
        const serviceUrl = db.data.settings.serviceUrl;
        const host = serviceOrigin(serviceUrl).origin;
        const p = await probeCertificate(host);
        if (serviceUrl !== db.data.settings.serviceUrl) throw new Error('服务地址已更改，请重新读取证书');
        recentProbe = { host, fingerprint: p.fingerprint, time: Date.now() };
        return p;
      }
      case 'pin': {
        const pin = requireString(arg, '证书指纹', 100).replace(/:/g, '').toUpperCase();
        if (!recentProbe || recentProbe.host !== serviceOrigin(db.data.settings.serviceUrl).origin || recentProbe.fingerprint !== pin || Date.now() - recentProbe.time > 300000) throw new Error('请重新读取并核对当前服务证书');
        db.data.settings.pinnedFingerprint = pin; await db.save(); emit(true); return refreshList();
      }
      case 'clearPin': db.data.settings.pinnedFingerprint = ''; await db.save(); emit(true); return;
      case 'retainZip': {
        if (typeof arg !== 'boolean') throw new Error('保留原包选项无效');
        db.data.settings.retainZip = arg; await db.save(); emit(true); return;
      }
      case 'setHuaweiImportPreference': {
        if (!isImportPreference(arg)) throw new Error('无效的华为导入策略');
        db.data.settings.huaweiImportPreference = arg;
        await db.save(); emit(true); return;
      }
      case 'listHuaweiBrowsers': return listHuaweiBrowsers();
      case 'selectHuaweiBrowser': {
        if (arg === '') return saveHuaweiBrowserPath('');
        const selected = requireString(arg, '浏览器程序', 4096);
        const browser = (await listHuaweiBrowsers()).find(option => option.executablePath === selected);
        if (!browser) throw new Error('找不到该浏览器，请重新打开设置或选择浏览器程序');
        return saveHuaweiBrowserPath(browser.executablePath);
      }
      case 'chooseHuaweiBrowser': {
        const result = await dialog.showOpenDialog(window!, {
          title: '选择已安装的 Chromium 浏览器',
          properties: ['openFile'],
          filters: [{ name: '浏览器程序', extensions: ['exe'] }],
          defaultPath: db.data.settings.huaweiBrowserPath || (await listHuaweiBrowsers())[0]?.executablePath,
        });
        if (result.canceled || !result.filePaths.length) return null;
        const browser = await resolveHuaweiBrowser(result.filePaths[0]);
        return saveHuaweiBrowserPath(browser.executablePath);
      }
      case 'serviceUrl': {
        db.data.settings.serviceUrl = serviceOrigin(requireString(arg, '服务地址', 300)).origin;
        db.data.settings.pinnedFingerprint = ''; recentProbe = null; listing = null; listError = '';
        await db.save(); emit(true); return refreshList();
      }
      case 'chooseArchiveRoot': {
        const selected = await chooseDirectory(); if (!selected) return null;
        const previous = db.data.settings.archiveRoot;
        if (previous && previous.toLocaleLowerCase() !== selected.toLocaleLowerCase() && !db.data.settings.searchRoots.some(r => r.toLocaleLowerCase() === previous.toLocaleLowerCase())) db.data.settings.searchRoots.push(previous);
        db.data.settings.searchRoots = db.data.settings.searchRoots.filter(r => r.toLocaleLowerCase() !== selected.toLocaleLowerCase());
        db.data.settings.archiveRoot = selected; await db.save(); emit(true);
        void index.rebuild(() => emit()).then(() => emit(true)); pump(); return selected;
      }
      case 'addSearchRoot': {
        const selected = await chooseDirectory(); if (!selected) return null;
        if (!db.data.settings.searchRoots.some(r => r.toLocaleLowerCase() === selected.toLocaleLowerCase())) db.data.settings.searchRoots.push(selected);
        await db.save(); void index.rebuild(() => emit()).then(() => emit(true)); emit(true); return selected;
      }
      case 'removeSearchRoot': {
        const root = requireString(arg, '搜索目录', 4096);
        db.data.settings.searchRoots = db.data.settings.searchRoots.filter(r => r !== root); await db.save();
        void index.rebuild(() => emit()).then(() => emit(true)); emit(true); return;
      }
      case 'reindex': await index.rebuild(() => emit()); emit(true); return;
      case 'search': return index.query(typeof arg === 'string' ? arg.slice(0, 200) : '');
      case 'openFolder': return openFolder(arg);
      case 'deleteArchive': return deleteArchive(requireString(arg, '归档标识'));
      case 'enqueue': return enqueue([validatedGroup(arg)]);
      case 'enqueueHuaweiUpload': {
        if (!arg || typeof arg !== 'object') throw new Error('无效的上传参数');
        const value = arg as { group?: unknown; radiusMode?: unknown };
        const group = validatedGroup(value.group);
        const radiusMode = parseRadiusMode(value.radiusMode);
        if (group.platform !== 'huawei') throw new Error('自动化上传仅支持华为组件');
        if (!db.data.settings.archiveRoot) throw new Error('请先选择归档根目录');
        const key = groupKey(group);
        if (db.data.uploads.some(upload => upload.key === key)) return false;
        const upload = freshHuaweiUpload({ key, group }, radiusMode, db.data.settings.huaweiImportPreference);
        db.data.uploads.unshift(upload);
        await queueHuaweiUpload(upload);
        return true;
      }
      case 'clearCompleted': {
        const count = hideCompleted(db.data, arg);
        if (count) { await db.save(); emit(true); }
        return count;
      }
      case 'cancelQueuedUpload': {
        const upload = uploadByKey(arg);
        if (!canCancelUpload(upload, runningUpload)) throw new Error('只能取消尚未开始的上传');
        return setUpload(upload, 'cancelled', '已取消上传，保留本地归档');
      }
      case 'retryHuaweiUpload': {
        const upload = uploadByKey(arg);
        if (upload.status === 'waiting-login' && runningUpload === upload && upload.profileRoot) {
          const browser = await resolveHuaweiBrowser(upload.browserPath);
          await huaweiBrowser.open(upload.profileRoot, browser);
          return;
        }
        if (upload.status !== 'failed' && upload.status !== 'cancelled') throw new Error('只能重试未完成的华为上传');
        if (preparingUploads.has(upload.key)) throw new Error('归档队列正在更新，请稍后重试');
        return queueHuaweiUpload(upload);
      }
      case 'restartHuaweiUpload': {
        if (!arg || typeof arg !== 'object') throw new Error('无效的上传参数');
        const value = arg as { key?: unknown; radiusMode?: unknown };
        const upload = uploadByKey(value.key);
        if (!canRestartHuaweiUpload(upload) || upload === runningUpload || preparingUploads.has(upload.key)) {
          throw new Error('此上传任务正在执行，请在任务结束后重新上传');
        }
        const fresh = freshHuaweiUpload(upload, parseRadiusMode(value.radiusMode), db.data.settings.huaweiImportPreference);
        db.data.uploads = db.data.uploads.map(job => job === upload ? fresh : job);
        return queueHuaweiUpload(fresh);
      }
      case 'selectHuaweiImportMethod': {
        if (!arg || typeof arg !== 'object') throw new Error('导入方式参数无效');
        const value = arg as { key?: unknown; method?: unknown; hwtFile?: unknown };
        const upload = uploadByKey(value.key);
        if (upload.status !== 'waiting-method' || upload.projectId || upload.createPending) throw new Error('该任务当前无法选择导入方式');
        if (value.method !== 'cards' && value.method !== 'hwt') throw new Error('导入方式无效');
        if (value.method === 'hwt') {
          const file = requireString(value.hwtFile, 'HWT 文件', 4096);
          if (!upload.hwtFiles?.includes(file)) throw new Error('该文件不属于此作品的 HWT 归档');
          upload.hwtFile = file;
          upload.title = undefined;
        } else upload.hwtFile = undefined;
        upload.importMethod = value.method;
        return queueHuaweiUpload(upload);
      }
      case 'reselectHuaweiImportMethod': {
        const upload = uploadByKey(arg);
        if (upload.status !== 'failed' || upload.projectId || upload.createPending || !upload.hwtFiles?.length) {
          throw new Error('该任务当前无法更改导入方式');
        }
        upload.importMethod = undefined;
        upload.hwtFile = undefined;
        return setUpload(upload, 'waiting-method', '归档包含 HWT，请选择导入方式');
      }
      case 'resolveHuaweiCreate': {
        if (typeof arg !== 'object' || !arg) throw new Error('创建核对参数无效');
        const value = arg as { key?: unknown; url?: unknown; confirmedMissing?: unknown };
        const upload = uploadByKey(value.key);
        if (upload.status !== 'needs-review') throw new Error('此任务无需核对创建结果');
        if (value.confirmedMissing === true) {
          upload.projectId = undefined;
          upload.manuallyLinked = false;
        } else {
          const id = parseHuaweiProjectUrl(requireString(value.url, '华为作品链接'));
          if (!id) throw new Error('请输入 Theme Studio 编辑器中的完整作品链接');
          if (db.data.uploads.some(job => job !== upload && job.projectId === id)) throw new Error('此华为作品已关联另一个上传任务');
          upload.projectId = id;
          upload.manuallyLinked = true;
        }
        upload.createPending = false;
        return queueHuaweiUpload(upload);
      }
      case 'openHuaweiProject': {
        const upload = uploadByKey(arg);
        if (!upload.profileRoot || !upload.projectId) throw new Error('华为作品链接尚不可用');
        if (runningUpload) throw new Error('浏览器正在处理上传，完成后可打开作品');
        const browser = await resolveHuaweiBrowser(upload.browserPath || db.data.settings.huaweiBrowserPath);
        await huaweiBrowser.showProject(upload.profileRoot, browser, upload.projectId);
        return;
      }
      case 'enqueuePending': return enqueue((listing?.groups || []).filter(g => g.pendingCount > 0));
      case 'pendingCount': return (listing?.groups || []).filter(g => g.pendingCount > 0).length;
      case 'pauseQueue': downloads.set(Boolean(arg)); emit(true); pump(); return;
      case 'cancelQueued': {
        const key = requireString(arg, '任务标识'); const job = db.data.jobs.find(j => j.key === key);
        if (!job || job.status !== 'queued') throw new Error('只能取消未开始的任务');
        await update(job, 'cancelled', '已取消'); return;
      }
      case 'retry': {
        const key = requireString(arg, '任务标识'); const job = db.data.jobs.find(j => j.key === key);
        if (!job || !['failed', 'cancelled'].includes(job.status)) throw new Error('只能重试失败或取消的任务');
        job.status = 'queued'; job.stage = '等待重试'; job.error = undefined; job.progress = 0; job.received = 0;
        job.updatedAt = new Date().toISOString();
        await db.save(); emit(true); pump(); return;
      }
      case 'revalidate': {
        const key = requireString(arg, '任务标识'); const record = db.data.archives.find(a => a.key === key);
        if (!record) throw new Error('没有本地归档记录');
        await verifyInstalled(record.path, record.sha256, record.archiveBytes);
        record.verifiedAt = new Date().toISOString(); await db.save(); emit(true); return;
      }
      case 'redownload': {
        const group = validatedGroup(arg, false); const key = groupKey(group);
        if (controllers.has(workKey(group))) throw new Error('任务正在执行');
        db.data.jobs = db.data.jobs.filter(j => j.key !== key);
        return enqueue([group], true);
      }
      default: throw new Error('未知操作');
    }
  });
}
async function createWindow() {
  window = new BrowserWindow({ width: 1360, height: 860, minWidth: 900, minHeight: 620, backgroundColor: '#53697a',
    title: 'AI 组件测试归档工具', show: false, titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#53697a00', symbolColor: '#f4f7f9', height: 64 },
    webPreferences: { preload: path.join(__dirname, '../preload/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', e => e.preventDefault());
  const catchUp=()=>window?.webContents.send('app:state',snapshot());
  window.on('show',catchUp);window.on('restore',catchUp);
  window.on('focus', () => { void reconcileArchives().catch(console.warn); });
  if (process.env.VITE_DEV_SERVER_URL) await window.loadURL(process.env.VITE_DEV_SERVER_URL);
  else await window.loadFile(path.join(__dirname, '../../dist/index.html'));
  desktop=new Desktop(window,home,isolated,async()=>{await readWorkbench({...db.data.settings},false);});
  window.on('close',event=>{
    if(!quitting&&desktop?.trayClose){event.preventDefault();window?.hide();}
    else if(!quitting){event.preventDefault();app.quit();}
  });
  await desktop.start();desktop.updateTasks(snapshot());
  if(!desktop.quiet)window.show();
}
app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await db.load();
  protocol.handle(coverScheme, incoming => coverResponse({ ...db.data.settings }, incoming));
  await reconcileArchives();
  await db.save(); registerIpc(); await createWindow();
  if (db.data.settings.archiveRoot || db.data.settings.searchRoots.length) void index.rebuild(() => emit()).then(() => emit(true));
  setInterval(() => { if (!quitting&&window?.isVisible()&&!window.isMinimized()) void reconcileArchives().catch(console.warn); }, 4000).unref();
  setInterval(()=>{
    const interval=desktop?.feedbackInterval;
    if(!interval||quitting||syncRequest||!lastCheck||Date.now()-lastCheck<interval)return;
    void readWorkbench({...db.data.settings},true).catch(()=>{});
  },2000).unref();
  if(!isolated){void refreshList(); pump();}
}).catch(err=>{
  console.error(err);
  if(!isolated)dialog.showErrorBox('桌面助手启动失败',err.message);
  app.exit(1);
});
app.on('window-all-closed', () => { app.quit(); });
app.on('before-quit', event => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  desktop?.stop();
  void huaweiBrowser.close().catch(() => {}).finally(() => app.quit());
});
