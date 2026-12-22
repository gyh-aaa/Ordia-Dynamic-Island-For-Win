import fs from 'node:fs/promises';
import path from 'node:path';
import { ArchiveRecord } from '../shared/types';
import { verifyInstalled } from './archive';
import { validateZipPath } from './paths';

export type HuaweiCardSize = '2*2' | '2*4' | '4*4';
export type HuaweiCardSource = { size: HuaweiCardSize; xml: string };
export type HuaweiSource = {
  cards: HuaweiCardSource[];
  specVersion: '7.0';
  resourceDirectory: string;
  resources: string[];
};
type HuaweiArchiveContents = { base: string; files: string[]; hwtFiles: string[] };

const sizeByFolder = new Map<string, HuaweiCardSize>([
  ['w2_h2', '2*2'], ['w4_h2', '2*4'], ['w4_h4', '4*4'],
]);
const cardPath = /^((?:素材\/)?theme-widget\/)?(w\d+_h\d+)\/(?:(component_[^/]+)\/)?manifest\.xml$/i;

export async function readHuaweiArchive(archive: ArchiveRecord): Promise<HuaweiArchiveContents> {
  const manifest = await verifyInstalled(archive.path, archive.sha256, archive.archiveBytes);
  const prefix = manifest.zipPrefix ? validateZipPath(manifest.zipPrefix) : '';
  const base = manifest.schema === 2 ? archive.path : path.join(archive.path, '原始目录', prefix);
  const files = (manifest.files as { path: string; directory?: boolean }[])
    .filter(file => !file.directory && !file.path.endsWith('/')).map(file => file.path)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return { base, files, hwtFiles: files.filter(file => path.posix.extname(file).toLowerCase() === '.hwt') };
}

export function hwtImportPath(archive: HuaweiArchiveContents, selected?: string) {
  if (!selected || !archive.hwtFiles.includes(selected)) throw new Error('所选 HWT 文件不在已校验的归档中');
  return path.join(archive.base, selected);
}

export async function readHuaweiSource({ base, files }: HuaweiArchiveContents): Promise<HuaweiSource> {
  const scripts = files.flatMap(file => {
    const match = cardPath.exec(file);
    return match ? [{ file, root: match[1] ?? '', sizeDir: match[2].toLowerCase() }] : [];
  });
  if (!scripts.length) throw new Error('尺寸目录下未找到卡片 manifest.xml');
  if (scripts.length > 20) throw new Error('Theme Studio 的卡片套装最多包含 20 张卡片');
  const themeRoot = scripts[0].root;
  if (scripts.some(script => script.root !== themeRoot)) throw new Error('归档中存在多个组件根目录，请核对素材与脚本的归属');

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const cards = await Promise.all(scripts.map(async script => {
    const size = sizeByFolder.get(script.sizeDir);
    if (!size) throw new Error(`不支持的卡片尺寸目录：${script.sizeDir}`);
    const xml = decoder.decode(await fs.readFile(path.join(base, script.file)));
    if (!xml.trim()) throw new Error(`卡片 XML 为空：${script.file}`);
    return { size, xml };
  }));
  const resourcePrefix = `${themeRoot}res/`;
  const resources = files.filter(name => name.startsWith(resourcePrefix)).map(name => name.slice(themeRoot.length));
  const resourceDirectory = path.join(base, resourcePrefix);
  // The browser folder picker includes every file on disk, so check the exact file set first.
  const onDisk = await fs.readdir(resourceDirectory, { recursive: true, withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT' && resources.length === 0) return [];
    throw error;
  });
  const resourceSet = new Set(resources);
  let fileCount = 0;
  for (const entry of onDisk) {
    if (entry.isDirectory()) continue;
    const relative = path.relative(path.join(base, themeRoot), path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
    if (!entry.isFile() || !resourceSet.has(relative)) throw new Error(`素材目录包含未归档的文件：${relative}`);
    fileCount++;
  }
  if (fileCount !== resources.length) throw new Error('素材目录缺少归档中的文件');
  return { cards, specVersion: '7.0', resourceDirectory, resources };
}
