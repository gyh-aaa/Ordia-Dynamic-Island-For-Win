import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import yazl from 'yazl';
import selfsigned from 'selfsigned';
import { archiveRelative, insideRoot, safeSegment, validateZipPath } from './paths';
import { extractArchive, hashFile, downloadArchive, downloadDeliveryArchive, publishArchive, verifyInstalled } from './archive';
import { FolderIndex } from './search';
import { coverResponse } from './covers';
import { endpoint, getListing, prepare, prepareArchive, probeCertificate, serviceOrigin } from './network';
import { workCoverPaths, workCoverUrl } from '../shared/covers';
import { Group, Prepared, Settings, canEnqueue, groupKey, parseListing, parsePrepared } from '../shared/types';
import { hwtImportPath, readHuaweiArchive, readHuaweiSource } from './huawei-source';
import { huaweiSceneFor, parseHuaweiProjectUrl } from './huawei-browser';
import { huaweiProfileDirectory, listHuaweiBrowsers, resolveHuaweiBrowser } from './huawei-browser-paths';
import { archiveRecycleTarget, findMissingArchives } from './archive-lifecycle';
import { defaults, Storage } from './storage';
import { freshHuaweiUpload, resolveHuaweiImport } from './huawei-upload-job';

const group: Group = { taskId: 'task-1', platform: 'oppo', title: '柔彩/圆境', producer: '姚燕芳', items: [], components: [], pendingCount: 1, versionKey: 'version-1' };
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');
let dirs: string[] = [];
afterEach(async () => { for (const dir of dirs) await fs.rm(dir, { recursive: true, force: true }); dirs = []; });
async function temp() { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-archive-test-')); dirs.push(dir); return dir; }
async function zip(entries: { name: string; data: string }[]) {
  const z = new yazl.ZipFile(); for (const e of entries) z.addBuffer(Buffer.from(e.data), e.name);
  z.end(); const chunks: Buffer[] = []; for await (const chunk of z.outputStream) chunks.push(chunk as Buffer); return Buffer.concat(chunks);
}
function prep(bytes: Buffer, files: unknown[]): Prepared { return { id: 'stable-id', taskId: group.taskId, platform: group.platform, title: group.title, folderName: '目录', versionKey: group.versionKey, files, bytes: 100, archiveBytes: bytes.length, archiveSha256: sha(bytes), downloadUrl: '/api/component-tests/web/folders/stable-id/download' }; }

describe('接口响应和版本', () => {
  it('拒绝 schema 变化、缺字段和版本不匹配', () => {
    expect(() => parseListing({ schema: 'other', groups: [], producers: [] })).toThrow();
    expect(() => parsePrepared({ id: 'x' })).toThrow();
    expect(groupKey(group)).not.toBe(groupKey({ ...group, versionKey: 'version-2' }));
    expect(canEnqueue({ status: 'done' })).toBe(false);
    expect(canEnqueue({ status: 'running' })).toBe(false);
    expect(canEnqueue({ status: 'failed' })).toBe(true);
  });
  it('保留中文目录并处理非法名称和路径边界', () => {
    expect(safeSegment('姚燕芳')).toBe('姚燕芳');
    expect(safeSegment('CON')).toBe('_CON');
    expect(safeSegment('作品:一')).toBe('作品＿一');
    expect(archiveRelative(group, prep(Buffer.alloc(1), []))).toBe(path.join('姚燕芳', '柔彩＿圆境', '目录'));
    expect(insideRoot(path.join('C:\\root', 'child'), 'C:\\root')).toBe(true);
    expect(() => validateZipPath('../secret')).toThrow();
    expect(() => validateZipPath('C:/secret')).toThrow();
    expect(() => validateZipPath('a\\b')).toThrow();
    expect(() => validateZipPath('CON.txt')).toThrow();
  });
});

describe('华为自动化上传', () => {
  it('重新上传按当前策略重新判断，清除旧作品、上传方式和检查点', () => {
    const previous = {
      key: 'same-version', group: { ...group, platform: 'huawei' as const, title: '一'.repeat(32) },
      status: 'done' as const, stage: '已导入', projectId: 'previous-project', title: '旧作品',
      createPending: true, manuallyLinked: true, importMethod: 'hwt' as const, hwtFile: '作品.hwt',
      archiveSha256: 'previous-archive', error: 'previous-error',
    };
    const fresh = freshHuaweiUpload(previous, 'never', 'prefer-hwt');
    expect(fresh).toMatchObject({ key: previous.key, group: previous.group, status: 'queued', importPreference: 'prefer-hwt', radiusMode: 'never' });
    for (const field of ['projectId', 'createPending', 'manuallyLinked', 'importMethod', 'title', 'hwtFile', 'archiveSha256', 'error']) {
      expect(fresh).not.toHaveProperty(field);
    }
    resolveHuaweiImport(fresh, ['新包.HWT']);
    expect(fresh).toMatchObject({ importMethod: 'hwt', hwtFile: '新包.HWT' });
  });
  it.each([
    ['ask', 0, 'cards'], ['ask', 1, undefined], ['ask', 2, undefined],
    ['prefer-hwt', 0, 'cards'], ['prefer-hwt', 1, 'hwt'], ['prefer-hwt', 2, undefined],
    ['cards', 0, 'cards'], ['cards', 1, 'cards'], ['cards', 2, 'cards'],
  ] as const)('导入策略 %s，%i 个 HWT', (preference, count, method) => {
    const job = freshHuaweiUpload({ key: 'one', group }, 'auto', preference);
    const files = ['工程/文件.hwt', '第二个.HWT'].slice(0, count);
    resolveHuaweiImport(job, files);
    expect(job.importMethod).toBe(method);
    expect(job.hwtFile).toBe(method === 'hwt' ? files[0] : undefined);
    expect(job.hwtFiles).toEqual(files);
  });
  it('不覆盖更换导入方式的结果或已关联的旧版任务', () => {
    const job = freshHuaweiUpload({ key: 'one', group }, 'always', 'prefer-hwt');
    job.importMethod = 'cards';
    resolveHuaweiImport(job, ['a.hwt']);
    expect(job.importMethod).toBe('cards');
    const legacy = { ...job, importMethod: undefined, projectId: 'active' };
    resolveHuaweiImport(legacy, ['a.hwt']);
    expect(legacy.importMethod).toBeUndefined();
    const manual = { ...job, importPreference: 'cards' as const, importMethod: 'hwt' as const, hwtFile: 'b.hwt' };
    resolveHuaweiImport(manual, ['a.hwt', 'b.hwt']);
    expect(manual).toMatchObject({ importMethod: 'hwt', hwtFile: 'b.hwt' });
  });
  it('旧设置默认询问，重启保留导入策略，排队任务沿用入队时的选择', async () => {
    const file = path.join(await temp(), 'state.json');
    await fs.writeFile(file, JSON.stringify({ settings: {} }));
    const db = new Storage(file);
    await db.load();
    expect(db.data.settings.huaweiImportPreference).toBe('ask');
    db.data.uploads.push(freshHuaweiUpload({ key: 'one', group }, 'auto', db.data.settings.huaweiImportPreference));
    db.data.settings.huaweiImportPreference = 'prefer-hwt';
    await db.save();
    const next = new Storage(file);
    await next.load();
    expect(next.data.settings.huaweiImportPreference).toBe('prefer-hwt');
    expect(next.data.uploads[0].importPreference).toBe('ask');
  });
  it('没有 Chrome 时自动选 Edge，并优先使用用户指定的浏览器', async () => {
    const root = await temp();
    const edge = path.join(root, 'Microsoft/Edge/Application/msedge.exe');
    const chrome = path.join(root, 'Google/Chrome/Application/chrome.exe');
    await fs.mkdir(path.dirname(edge), { recursive: true });
    await fs.writeFile(edge, '');
    await expect(listHuaweiBrowsers([root])).resolves.toEqual([{ name: 'Microsoft Edge', executablePath: edge }]);
    await expect(resolveHuaweiBrowser(undefined, [root])).resolves.toMatchObject({ executablePath: edge });
    await fs.mkdir(path.dirname(chrome), { recursive: true });
    await fs.writeFile(chrome, '');
    await expect(resolveHuaweiBrowser(undefined, [root])).resolves.toMatchObject({ executablePath: chrome });
    await expect(resolveHuaweiBrowser(edge, [root])).resolves.toMatchObject({ executablePath: edge });
  });
  it('支持自定义安装路径，为 Edge 保留独立配置并兼容原有 Chrome 配置', async () => {
    const root = await temp();
    const executable = path.join(root, 'custom-browser.exe');
    await fs.writeFile(executable, '');
    await expect(resolveHuaweiBrowser(executable, [])).resolves.toMatchObject({ executablePath: executable });
    await expect(resolveHuaweiBrowser(path.join(root, 'missing.exe'), [])).rejects.toThrow(/找不到已选择的浏览器/);
    await expect(resolveHuaweiBrowser(undefined, [])).rejects.toThrow(/华为自动化浏览器/);
    expect(huaweiProfileDirectory(root, path.join(root, 'chrome.exe'))).toBe(path.join(root, '.theme-studio-profile'));
    expect(huaweiProfileDirectory(root, path.join(root, 'msedge.exe'))).toBe(path.join(root, '.theme-studio-profile-edge'));
    expect(huaweiProfileDirectory(root, executable)).not.toBe(huaweiProfileDirectory(root, path.join(root, 'msedge.exe')));
  });
  async function fixture(files: Record<string, string>) {
    const root = await temp();
    const entries = Object.entries(files).map(([name, content]) => [name, Buffer.from(content)] as const);
    for (const [name, content] of entries) {
      const target = path.join(root, name);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content);
    }
    const sha256 = sha('platform-zip');
    const archive = {
      key: 'huawei', taskId: 'huawei', platform: 'huawei' as const, versionKey: 'version', preparedId: 'id',
      path: root, verifiedAt: '', archiveBytes: 18, sha256,
    };
    await fs.writeFile(path.join(root, '归档元数据.json'), JSON.stringify({
      schema: 2, retainZip: false, archiveSha256: sha256, archiveBytes: archive.archiveBytes,
      files: [
        { path: '素材/theme-widget/res/', directory: true },
        ...entries.map(([name, content]) => ({ path: name, bytes: content.length, sha256: sha(content) })),
      ],
    }));
    return archive;
  }
  it.each([['w2_h2', '2*2', 'suit'], ['w4_h2', '2*4', 'middleSingle'], ['w4_h4', '4*4', 'largeSingle']] as const)(
    '从不含 HWT 的 %s 目录读取尺寸并选择编辑区',
    async (sizeDir, size, scene) => {
      const xml = '<Widget/>';
      const archive = await fixture({
        [`素材/theme-widget/${sizeDir}/component_1/manifest.xml`]: xml,
        '素材/theme-widget/res/a.png': '相同素材',
        '素材/theme-widget/res/nested/b.png': '相同素材',
      });
      const source = await readHuaweiSource(await readHuaweiArchive(archive));
      expect(source).toMatchObject({ cards: [{ size, xml }], specVersion: '7.0', resources: ['res/a.png', 'res/nested/b.png'] });
      expect(huaweiSceneFor(source.cards)).toBe(scene);
      await fs.writeFile(path.join(archive.path, '素材/theme-widget/res/extra.png'), '工作台归档外的文件');
      await expect(readHuaweiArchive(archive).then(readHuaweiSource)).rejects.toThrow(/未归档/);
    },
  );
  it('按自然顺序识别同尺寸的多张卡片及混合尺寸的套装', async () => {
    const archive = await fixture({
      '素材/theme-widget/w4_h4/component_1/manifest.xml': '<Widget id="large"/>',
      '素材/theme-widget/w4_h2/component_10/manifest.xml': '<Widget id="ten"/>',
      '素材/theme-widget/w4_h2/component_2/manifest.xml': '<Widget id="two"/>',
    });
    const source = await readHuaweiSource(await readHuaweiArchive(archive));
    expect(source.cards).toEqual([
      { size: '2*4', xml: '<Widget id="two"/>' },
      { size: '2*4', xml: '<Widget id="ten"/>' },
      { size: '4*4', xml: '<Widget id="large"/>' },
    ]);
    expect(huaweiSceneFor(source.cards)).toBe('suit');
    expect(source.resources).toEqual([]);
  });
  it('只列出已校验的 HWT，且不依赖卡片 XML 来选择直接导入', async () => {
    const archive = await fixture({ '卡片.hwt': '第一份内容', '工程/另一份.HWT': '第二份内容', '图像.png': '素材' });
    const contents = await readHuaweiArchive(archive);
    expect(contents.hwtFiles).toEqual(expect.arrayContaining(['卡片.hwt', '工程/另一份.HWT']));
    expect(contents.hwtFiles).toHaveLength(2);
    expect(hwtImportPath(contents, '工程/另一份.HWT')).toBe(path.join(archive.path, '工程/另一份.HWT'));
    expect(() => hwtImportPath(contents, '../其他作品.hwt')).toThrow(/不在已校验的归档中/);
    await expect(readHuaweiSource(contents)).rejects.toThrow(/未找到卡片/);
  });
  it('重启后阻止不确定的创建请求被重复提交', async () => {
    const root = await temp();
    const file = path.join(root, 'state.json');
    const state = new Storage(file);
    const huawei = { ...group, platform: 'huawei' as const };
    await fs.writeFile(file, JSON.stringify({
      ...defaults,
      uploads: [
        { key: 'uncertain', group: huawei, status: 'running', createPending: true },
        { key: 'resume', group: huawei, status: 'running', projectId: 'existing' },
        { key: 'login', group: huawei, status: 'waiting-login' },
        { key: 'prompt', group: huawei, status: 'waiting-confirm', createPending: true, importMethod: 'hwt' },
        { key: 'method', group: huawei, status: 'waiting-method', hwtFiles: ['卡片.hwt'] },
      ],
    }));
    await state.load();
    expect(state.data.uploads.map(job => [job.status, job.projectId])).toEqual([
      ['needs-review', undefined], ['queued', 'existing'], ['queued', undefined], ['needs-review', undefined], ['waiting-method', undefined],
    ]);
    expect(parseHuaweiProjectUrl('https://themestudio.cloud.huawei.com.cn/#/project/known-123')).toBe('known-123');
    expect(parseHuaweiProjectUrl('https://themestudio.cloud.huawei.com.cn.evil.com/#/project/known-123')).toBeUndefined();
  });
});

describe('本地归档状态', () => {
  it('检测手动移除的归档，保留暂时离线根目录中的记录', async () => {
    const root = await temp();
    const present = path.join(root, '正常作品');
    const removed = path.join(root, '已移动作品');
    const offline = path.join(root, '离线根目录');
    await fs.mkdir(present);
    await fs.mkdir(removed);
    await fs.rename(removed, path.join(root, '移出位置'));
    const record = (key: string, path: string) => ({
      key, path, taskId: group.taskId, platform: group.platform, versionKey: group.versionKey,
      preparedId: 'a', sha256: '', archiveBytes: 0, verifiedAt: '',
    });
    const available = record('1', present);
    const missing = record('2', removed);
    const unreachable = record('3', path.join(offline, '作品'));
    await expect(findMissingArchives([available, missing, unreachable], [root, offline])).resolves.toEqual([missing, unreachable]);
    await expect(findMissingArchives([unreachable], [offline])).resolves.toEqual([]);
    const index = new FolderIndex(() => [root]);
    await index.addArchive(present, root);
    index.removeArchives([present]);
    expect(index.query('正常作品')).toEqual([]);
  });
  it('回收站目标必须是已配置根目录内的归档目录', async () => {
    const root = await temp();
    const other = await temp();
    const folder = path.join(root, '平台归档');
    await fs.mkdir(folder);
    await expect(archiveRecycleTarget(folder, [root])).resolves.toBe(await fs.realpath(folder));
    await expect(archiveRecycleTarget(folder, [root, folder])).rejects.toThrow(/根目录/);
    await expect(archiveRecycleTarget(other, [root])).rejects.toThrow(/不可用/);
    await expect(archiveRecycleTarget(path.join(root, '已删除'), [root])).resolves.toBeUndefined();
  });
});

describe('ZIP 和索引', () => {
  it('根据 ZIP 内容生成文件大小和 SHA-256，拒绝大小写冲突', async () => {
    const dir = await temp(); const data = await zip([{ name: '目录/A.txt', data: 'hello' }]);
    const file = path.join(dir, 'ok.zip'); await fs.writeFile(file, data);
    const extracted = await extractArchive(file, path.join(dir, 'out'), prep(data, []));
    expect(extracted).toEqual({ zipPrefix: '目录/', files: [{ path: 'A.txt', bytes: 5, sha256: sha('hello') }] });
    expect(await fs.readFile(path.join(dir, 'out', '目录', 'A.txt'), 'utf8')).toBe('hello');
    const broken = await zip([{ name: '目录/A.txt', data: 'hello' }, { name: '目录/a.txt', data: 'other' }]);
    const collision = path.join(dir, 'collision.zip'); await fs.writeFile(collision, broken);
    await expect(extractArchive(collision, path.join(dir, 'bad'), prep(broken, []))).rejects.toThrow(/冲突/);
    const invalid = Buffer.from(data);
    const entryOffset = invalid.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    invalid.writeUInt32LE(0, entryOffset + 16);
    const invalidFile = path.join(dir, 'invalid.zip'); await fs.writeFile(invalidFile, invalid);
    await expect(extractArchive(invalidFile, path.join(dir, 'bad-crc'), prep(invalid, []))).rejects.toThrow(/CRC-32 校验失败/);
  });
  it('阻止 ZIP 路径穿越并递归索引中文文件夹', async () => {
    const dir = await temp(); const original = await zip([{ name: 'safe.txt', data: 'ok' }]);
    const evil = Buffer.from(original);
    for (let at = evil.indexOf(Buffer.from('safe.txt')); at >= 0; at = evil.indexOf(Buffer.from('safe.txt'), at + 8)) evil.write('../x.txt', at, 'ascii');
    const file = path.join(dir, 'evil.zip'); await fs.writeFile(file, evil);
    await expect(extractArchive(file, path.join(dir, 'out'), prep(evil, []))).rejects.toThrow();
    await fs.mkdir(path.join(dir, '姚燕芳', '柔彩圆境'), { recursive: true });
    const index = new FolderIndex(() => [dir]); await index.rebuild();
    expect(index.query('柔彩').some(x => x.name === '柔彩圆境')).toBe(true);
    expect(index.query('不存在')).toHaveLength(0);
  });
  it('识别真实服务使用的外层目录，并在归档后重新校验文件', async () => {
    const dir = await temp();
    const data = await zip([{ name: '平台原目录/作品/文件.txt', data: '完整文件' }]);
    const p = prep(data, [{ path: '作品/文件.txt', bytes: Buffer.byteLength('完整文件'), sha256: sha('完整文件') }]);
    p.folderName = '平台原目录';
    const folder = path.join(dir, 'version'); await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, '原包.zip'), data);
    const { zipPrefix: prefix } = await extractArchive(path.join(folder, '原包.zip'), path.join(folder, '原始目录'), p);
    expect(prefix).toBe('平台原目录/');
    await fs.writeFile(path.join(folder, '归档元数据.json'), JSON.stringify({ schema: 1, files: p.files, zipPrefix: prefix, archiveSha256: p.archiveSha256, archiveBytes: p.archiveBytes }));
    await verifyInstalled(folder, p.archiveSha256, p.archiveBytes);
    await fs.writeFile(path.join(folder, '原始目录', '平台原目录', '作品', '文件.txt'), '已篡改');
    await expect(verifyInstalled(folder, p.archiveSha256, p.archiveBytes)).rejects.toThrow(/校验失败/);
  });
  it('直接发布原始平台文件夹，可不保留 ZIP，并为同名新版避免覆盖', async () => {
    const root = await temp();
    const data = await zip([{ name: '目录/文件.txt', data: '内容' }]);
    const p = prep(data, [{ path: '文件.txt', bytes: Buffer.byteLength('内容'), sha256: sha('内容') }]);
    const stage = path.join(root, '.archive-staging', 'one'); await fs.mkdir(stage, { recursive: true });
    await fs.writeFile(path.join(stage, '原包.zip'), data);
    const extracted = await extractArchive(path.join(stage, '原包.zip'), path.join(stage, '原始目录'), p);
    const first = await publishArchive(root, group, p, stage, extracted, false);
    expect(first.path).toBe(path.join(root, '姚燕芳', '柔彩＿圆境', '目录'));
    expect(await fs.readFile(path.join(first.path, '文件.txt'), 'utf8')).toBe('内容');
    await expect(fs.stat(path.join(first.path, '原包.zip'))).rejects.toThrow();
    await verifyInstalled(first.path, p.archiveSha256, p.archiveBytes);
    const newer = { ...p, id: 'different-version', versionKey: 'version-2' };
    const stage2 = path.join(root, '.archive-staging', 'two'); await fs.mkdir(stage2, { recursive: true });
    await fs.writeFile(path.join(stage2, '原包.zip'), data);
    const extracted2 = await extractArchive(path.join(stage2, '原包.zip'), path.join(stage2, '原始目录'), newer);
    const second = await publishArchive(root, { ...group, versionKey: 'version-2' }, newer, stage2, extracted2, true);
    expect(second.path).not.toBe(first.path);
    expect(await fs.readFile(path.join(first.path, '文件.txt'), 'utf8')).toBe('内容');
    await verifyInstalled(second.path, newer.archiveSha256, newer.archiveBytes);
  });
  it('重新下载按新版 ZIP 整体替换旧归档，即使服务端文件清单仍是旧版', async () => {
    const root = await temp();
    const stagingRoot = path.join(root, '.archive-staging');
    const oldStage = path.join(stagingRoot, 'old');
    await fs.mkdir(oldStage, { recursive: true });
    const original = await zip([{ name: '目录/manifest.xml', data: 'old' }, { name: '目录/过时/预览.png', data: 'old' }]);
    const old = prep(original, [{ path: 'manifest.xml', bytes: 3, sha256: sha('old') }, { path: '过时/预览.png', bytes: 3, sha256: sha('old') }]);
    await fs.writeFile(path.join(oldStage, '原包.zip'), original);
    const oldExtracted = await extractArchive(path.join(oldStage, '原包.zip'), path.join(oldStage, '原始目录'), old);
    const first = await publishArchive(root, group, old, oldStage, oldExtracted, true);
    const index = new FolderIndex(() => [root]);
    await index.addArchive(first.path, root);
    expect(index.query('过时')).toHaveLength(1);

    const updatedGroup = { ...group, versionKey: 'version-2' };
    const data = await zip([{ name: '新版目录/manifest.xml', data: 'updated manifest' }, { name: '新版目录/新增/组件.xml', data: 'new component' }]);
    const updated = { ...prep(data, old.files), id: 'new-id', versionKey: updatedGroup.versionKey, folderName: '新版目录' };
    const stage = path.join(stagingRoot, 'new');
    await fs.mkdir(stage);
    await fs.writeFile(path.join(stage, '原包.zip'), data);
    const extracted = await extractArchive(path.join(stage, '原包.zip'), path.join(stage, '原始目录'), updated);
    const previous = { key: groupKey(group), taskId: group.taskId, platform: group.platform, versionKey: old.versionKey,
      preparedId: old.id, path: first.path, sha256: old.archiveSha256, archiveBytes: old.archiveBytes, verifiedAt: '' };
    const replaced = await publishArchive(root, updatedGroup, updated, stage, extracted, false, previous);

    expect(replaced).toEqual({ path: first.path, adopted: false });
    expect(await fs.readdir(replaced.path)).toEqual(expect.arrayContaining(['manifest.xml', '新增', '归档元数据.json']));
    await expect(fs.stat(path.join(replaced.path, '过时'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(path.join(replaced.path, '原包.zip'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await fs.readdir(stagingRoot)).some(name => name.startsWith('.old-'))).toBe(false);
    await verifyInstalled(replaced.path, updated.archiveSha256, updated.archiveBytes);
    await index.addArchive(replaced.path, root);
    expect(index.query('过时')).toHaveLength(0);
    expect(index.query('新增')).toHaveLength(1);
  });
  it('现有手工展开目录与清单一致时直接关联，不创建冗余层级', async () => {
    const root = await temp();
    const data = await zip([{ name: '目录/文件.txt', data: '内容' }]);
    const p = prep(data, [{ path: '文件.txt', bytes: Buffer.byteLength('内容'), sha256: sha('内容') }]);
    const target = path.join(root, archiveRelative(group, p));
    await fs.mkdir(target, { recursive: true }); await fs.writeFile(path.join(target, '文件.txt'), '内容');
    const stage = path.join(root, '.archive-staging', 'adopt'); await fs.mkdir(stage, { recursive: true });
    await fs.writeFile(path.join(stage, '原包.zip'), data);
    const extracted = await extractArchive(path.join(stage, '原包.zip'), path.join(stage, '原始目录'), p);
    const published = await publishArchive(root, group, p, stage, extracted, false);
    expect(published).toEqual({ path: target, adopted: true });
    await verifyInstalled(target, p.archiveSha256, p.archiveBytes);
  });
  it('手工目录内容不同则另建带版本标识的目录，不覆盖原文件', async () => {
    const root = await temp();
    const data = await zip([{ name: '目录/文件.txt', data: '正确' }]);
    const p = prep(data, [{ path: '文件.txt', bytes: Buffer.byteLength('正确'), sha256: sha('正确') }]);
    const target = path.join(root, archiveRelative(group, p));
    await fs.mkdir(target, { recursive: true }); await fs.writeFile(path.join(target, '文件.txt'), '用户版本');
    const stage = path.join(root, '.archive-staging', 'conflict'); await fs.mkdir(stage, { recursive: true });
    await fs.writeFile(path.join(stage, '原包.zip'), data);
    const extracted = await extractArchive(path.join(stage, '原包.zip'), path.join(stage, '原始目录'), p);
    const published = await publishArchive(root, group, p, stage, extracted, false);
    expect(published.path).not.toBe(target);
    expect(await fs.readFile(path.join(target, '文件.txt'), 'utf8')).toBe('用户版本');
    await verifyInstalled(published.path, p.archiveSha256, p.archiveBytes);
  });
});

describe('模拟工作台', () => {
  it('仅在正式包版本冲突时使用网页原包，并拒绝下载期间更新过的版本', async () => {
    const huawei = { ...group, platform: 'huawei' as const };
    const folderName = '云帧-华为组件卡';
    const sample = await zip([{ name: `${folderName}/素材/文件.txt`, data: '交付内容' }]);
    let deliveryRevisedAt = 'original';
    let changeDuringDownload = false;
    let errorCode = 'TEST_FORMAL_ARCHIVE_MISMATCH';
    let deliveryRequests = 0;
    const server = http.createServer((req, res) => {
      if (req.url === '/api/component-tests/web/list') {
        return res.end(JSON.stringify({ schema: 'canvas-test-web-v1', producers: [], groups: [{ ...huawei, deliveryRevisedAt }] }));
      }
      if (req.url === '/api/component-tests/web/prepare') {
        return res.writeHead(409).end(JSON.stringify({ schema: 'canvas-component-tests-error-v1', error: { code: errorCode } }));
      }
      if (req.url === '/api/component-tests/web/delivery/task-1/huawei/download') {
        deliveryRequests++;
        if (changeDuringDownload) deliveryRevisedAt = 'updated';
        return res.writeHead(200, {
          'content-type': 'application/zip', 'content-length': sample.length,
          'content-disposition': `attachment; filename="platform.zip"; filename*=UTF-8''${encodeURIComponent(folderName)}.zip`,
        }).end(sample);
      }
      res.writeHead(404).end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('no address');
      const settings = { ...defaults.settings, serviceUrl: `http://127.0.0.1:${address.port}` };
      const refresh = async () => (await getListing(settings)).groups[0];
      const chosen = await prepareArchive(settings, huawei, refresh);
      expect(chosen.prepared).toBeUndefined();
      const root = await temp();
      const stage = path.join(root, '.archive-staging', 'delivery');
      await fs.mkdir(stage, { recursive: true });
      const file = path.join(stage, '原包.zip');
      const signal = new AbortController().signal;
      const archive = await downloadDeliveryArchive(settings, chosen.group, file, signal, () => {});
      expect(archive).toMatchObject({ folderName, archiveBytes: sample.length, archiveSha256: sha(sample), source: 'workbench-delivery' });
      const extracted = await extractArchive(file, path.join(stage, '原始目录'), archive, signal);
      const published = await publishArchive(root, huawei, archive, stage, extracted, true);
      await verifyInstalled(published.path, archive.archiveSha256, archive.archiveBytes);
      expect(await fs.readFile(path.join(published.path, '素材', '文件.txt'), 'utf8')).toBe('交付内容');

      errorCode = 'OTHER_CONFLICT';
      await expect(prepareArchive(settings, huawei, refresh)).rejects.toThrow(/OTHER_CONFLICT/);
      expect(deliveryRequests).toBe(1);
      changeDuringDownload = true;
      await expect(downloadDeliveryArchive(settings, huawei, path.join(stage, 'changed.zip'), signal, () => {})).rejects.toThrow(/版本已变化/);
    } finally { server.close(); }
  });

  it('接受 HTTP 和 HTTPS 主机地址，并拒绝带路径、账号或其他协议的地址', () => {
    expect(serviceOrigin('http://127.0.0.1:59294').origin).toBe(defaults.settings.serviceUrl);
    expect(serviceOrigin('https://localhost:12345/').origin).toBe('https://localhost:12345');
    for (const address of ['localhost', 'ftp://localhost', 'http://localhost/path', 'http://u:p@localhost', 'http://localhost?q=1', 'https://localhost#x']) {
      expect(() => serviceOrigin(address)).toThrow(/HTTP 或 HTTPS 服务地址/);
    }
  });

  it('保留华为作品和组件的封面版本，过滤无效参数和重复项', async () => {
    const base = '/api/component-tests/previews/' + 'a'.repeat(64);
    const version = 'b'.repeat(64);
    const work = `${base}?v=${version}`;
    const component = `${base}/components/component-1?v=${version}`;
    const invalid = [base + '?v=bad', work + '&extra=1', work + '&v=' + version, work + '#fragment', work + '&from=other'];
    expect(workCoverPaths({ ...group, platform: 'huawei',
      items: [work, work, ...invalid].map(previewUrl => ({ previewUrl })),
      components: [{ previewUrl: component }, { previewUrl: base }],
    })).toEqual([work, component, base]);
    for (const path of invalid) {
      const request = new Request(workCoverUrl(path, defaults.settings.serviceUrl));
      expect((await coverResponse(defaults.settings, request)).status).toBe(404);
    }
  });

  it.each(['http', 'https'])('通过 %s 读取混合平台列表和封面，并下载和归档华为作品', async protocol => {
    const sample = await zip([{ name: '目录/文件.txt', data: '测试内容' }]);
    const previewPath = '/api/component-tests/previews/' + 'a'.repeat(64);
    const versionedBase = '/api/component-tests/previews/' + 'b'.repeat(64);
    const versioned = [versionedBase + '?v=' + 'c'.repeat(64), versionedBase + '/components/component-1?v=' + 'd'.repeat(64)];
    const cover = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jHioAAAAASUVORK5CYII=', 'base64');
    const withPreview: Group = { ...group, platform: 'huawei', items: [{ previewUrl: previewPath }, { previewUrl: 'https://another.test/cover.png' }],
      components: [{ previewUrl: previewPath + '/components/component-1' }] };
    const prepared: Prepared = { ...prep(sample, [{ path: '目录/文件.txt', bytes: Buffer.byteLength('测试内容'), sha256: sha('测试内容') }]), platform: withPreview.platform };
    const handler: http.RequestListener = async (req, res) => {
      if (req.url === '/api/component-tests/web/list') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ schema: 'canvas-test-web-v1', producers: [{ name: '姚燕芳' }], groups: [withPreview, group] })); return; }
      if (req.url === previewPath || versioned.includes(req.url ?? '')) { res.setHeader('content-type', 'image/png'); res.end(cover); return; }
      if (req.url === previewPath + '/components/component-1') { res.setHeader('content-type', 'text/html'); res.end('<html>'); return; }
      if (req.url === '/api/component-tests/web/prepare') {
        let body = ''; for await (const c of req) body += c;
        const { taskId, platform, versionKey } = withPreview;
        expect(JSON.parse(body)).toEqual({ taskId, platform, versionKey });
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(prepared)); return;
      }
      if (req.url === prepared.downloadUrl) { res.setHeader('content-type', 'application/zip'); res.setHeader('content-length', sample.length); res.end(sample); return; }
      res.writeHead(404).end();
    };
    const server = protocol === 'https' ? (() => {
      const cert = selfsigned.generate([{ name: 'commonName', value: 'localhost' }], { days: 1, keySize: 2048, extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }] }] });
      return https.createServer({ key: cert.private, cert: cert.cert }, handler);
    })() : http.createServer(handler);
    await new Promise<void>(resolve => server.listen(0, resolve));
    try {
      const address = server.address(); if (!address || typeof address === 'string') throw new Error('no address');
      const settings: Settings = { ...defaults.settings, serviceUrl: `${protocol}://localhost:${address.port}` };
      if (protocol === 'https') {
        const probed = await probeCertificate(settings.serviceUrl);
        expect(probed.hostValid).toBe(true);
        settings.pinnedFingerprint = probed.fingerprint;
      } else {
        await expect(probeCertificate(settings.serviceUrl)).rejects.toThrow(/只有 HTTPS 服务地址/);
        settings.pinnedFingerprint = '旧证书指纹';
      }
      const otherProtocol = protocol === 'https' ? 'http' : 'https';
      expect(() => endpoint(settings, `${otherProtocol}://localhost:${address.port}${prepared.downloadUrl}`)).toThrow(/非预期下载地址/);
      const { groups } = await getListing(settings);
      expect(groups.map(g => g.platform)).toEqual(['huawei', 'oppo']);
      const covers = workCoverPaths(groups[0]);
      expect(covers).toEqual([previewPath, previewPath + '/components/component-1']);
      for (const path of [covers[0], ...versioned]) {
        const preview = await coverResponse(settings, new Request(workCoverUrl(path, settings.serviceUrl)));
        expect(preview.headers.get('content-type')).toBe('image/png');
        expect(Buffer.from(await preview.arrayBuffer())).toEqual(cover);
      }
      expect((await coverResponse(settings, new Request(workCoverUrl(covers[1], settings.serviceUrl)))).status).toBe(415);
      expect((await coverResponse(settings, new Request(workCoverUrl(covers[0], 'https://another.test')))).status).toBe(404);
      expect((await coverResponse(settings, new Request(workCoverUrl('/api/component-tests/web/list', settings.serviceUrl)))).status).toBe(404);
      const result = await prepare(settings, groups[0]);
      expect(result.archiveSha256).toBe(prepared.archiveSha256);
      const dir = await temp();
      const stage = path.join(dir, '.archive-staging', 'huawei');
      await fs.mkdir(stage, { recursive: true });
      const file = path.join(stage, '原包.zip');
      await downloadArchive(settings, result, file, new AbortController().signal, () => {});
      expect(await hashFile(file)).toEqual({ bytes: sample.length, sha256: sha(sample) });
      await expect(downloadArchive(settings, { ...result, archiveSha256: sha('wrong') }, path.join(stage, 'bad.zip'), new AbortController().signal, () => {})).rejects.toThrow(/SHA-256 校验失败/);
      const extracted = await extractArchive(file, path.join(stage, '原始目录'), result);
      const archive = await publishArchive(dir, groups[0], result, stage, extracted, false);
      await verifyInstalled(archive.path, result.archiveSha256, result.archiveBytes);
      const metadata = JSON.parse(await fs.readFile(path.join(archive.path, '归档元数据.json'), 'utf8'));
      expect(metadata.platform).toBe('huawei');
    } finally { server.close(); }
  });
});
