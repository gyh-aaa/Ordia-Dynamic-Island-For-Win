import fs from 'node:fs/promises';
import path from 'node:path';
import { ArchiveRecord } from '../shared/types';
import { insideRoot } from './paths';

async function reachableRoots(roots: string[]) {
  const resolved = await Promise.all(roots.filter(Boolean).map(async root => {
    const directory = await fs.realpath(root).catch(() => undefined);
    return directory ? { root, directory } : undefined;
  }));
  return resolved.filter(root => root !== undefined);
}

function missingPath(error: unknown) {
  const code = (error as NodeJS.ErrnoException)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

export async function findMissingArchives(archives: ArchiveRecord[], roots: string[]) {
  if (!archives.length) return [];
  const reachable = await reachableRoots(roots);
  const checked = await Promise.all(archives.map(async archive => {
    if (!reachable.some(root => insideRoot(archive.path, root.root))) return undefined;
    const missing = await fs.lstat(archive.path).then(stat => !stat.isDirectory(), missingPath);
    return missing ? archive : undefined;
  }));
  return checked.filter(archive => archive !== undefined);
}

export async function archiveRecycleTarget(folder: string, roots: string[]) {
  const reachable = await reachableRoots(roots);
  const containing = reachable.filter(root => insideRoot(folder, root.root));
  if (!containing.length) throw new Error('归档所在目录当前不可用，请检查归档根目录');
  if (containing.some(root => !path.relative(root.root, folder))) throw new Error('不能删除配置为根目录的文件夹');
  const stat = await fs.lstat(folder).catch(error => {
    if (missingPath(error)) return undefined;
    throw error;
  });
  if (!stat) return undefined;
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('此路径已不是原来的归档文件夹');
  const real = await fs.realpath(folder);
  if (!containing.some(root => insideRoot(real, root.directory)
    && !path.relative(path.join(root.directory, path.relative(root.root, folder)), real))
    || reachable.some(root => !path.relative(root.directory, real))) {
    throw new Error('归档路径与配置的目录不一致，无法移动到回收站');
  }
  return real;
}
