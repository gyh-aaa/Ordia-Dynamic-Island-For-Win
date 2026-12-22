import fs from 'node:fs/promises';
import path from 'node:path';
import { ArchiveRecord, FolderResult } from '../shared/types';
import { insideRoot } from './paths';

export class FolderIndex {
  folders: FolderResult[] = [];
  state = '尚未建立索引';
  constructor(private roots: () => string[], private archives: () => ArchiveRecord[] = () => []) {}
  private recordMap() { return new Map(this.archives().map(a => [path.resolve(a.path).toLocaleLowerCase('en-US'), a])); }
  private details(current: string, root: string, archiveRoot: boolean, records: Map<string, ArchiveRecord>) {
    const parts = path.relative(root, current).split(path.sep);
    let probe = path.resolve(current), record: ArchiveRecord | undefined;
    while (insideRoot(probe, root)) {
      record = records.get(probe.toLocaleLowerCase('en-US')); if (record || probe === path.dirname(probe)) break;
      probe = path.dirname(probe);
    }
    return { producer: archiveRoot ? parts[0] : undefined, title: archiveRoot ? parts[1] : undefined,
      platform: record?.platform, version: record?.versionKey };
  }
  async rebuild(onProgress?: () => void) {
    this.state = '正在扫描目录'; this.folders = []; onProgress?.();
    const visited = new Set<string>(), records = this.recordMap(); let count = 0;
    const configured = this.roots();
    for (const rootValue of configured) {
      if (!rootValue) continue;
      const root = path.resolve(rootValue);
      const realRoot = await fs.realpath(root).catch(() => root);
      const archiveRoot = rootValue === configured[0];
      const stack = [root];
      while (stack.length) {
        const current = stack.pop()!;
        let stat: Awaited<ReturnType<typeof fs.lstat>>;
        try { stat = await fs.lstat(current); } catch { continue; }
        if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
        let real: string; try { real = await fs.realpath(current); } catch { continue; }
        const key = real.toLocaleLowerCase('en-US'); if (visited.has(key)) continue; visited.add(key);
        if (!insideRoot(real, realRoot)) continue;
        this.folders.push({ path: current, name: path.basename(current), root, ...this.details(current, root, archiveRoot, records) });
        count++; if (count % 250 === 0) { onProgress?.(); await new Promise(resolve => setImmediate(resolve)); }
        if (count > 500000) { this.state = '目录过多，索引已停止于 50 万项'; onProgress?.(); return; }
        let children: string[];
        try {
          children = (await fs.readdir(current, { withFileTypes: true }))
            .filter(e => e.isDirectory() && !e.isSymbolicLink() && !e.name.startsWith('.archive-staging') && !e.name.startsWith('.theme-studio-profile'))
            .map(e => path.join(current, e.name));
        }
        catch { continue; }
        stack.push(...children);
      }
    }
    this.state = `已索引 ${this.folders.length} 个文件夹`; onProgress?.();
  }
  async addArchive(folder: string, root: string) {
    this.folders = this.folders.filter(f => !insideRoot(f.path, folder));
    const records = this.recordMap();
    const stack = [folder];
    while (stack.length) {
      const p = stack.pop()!;
      this.folders.push({ path: p, name: path.basename(p), root, ...this.details(p, root, true, records) });
      try { stack.push(...(await fs.readdir(p, { withFileTypes: true })).filter(e => e.isDirectory() && !e.isSymbolicLink()).map(e => path.join(p, e.name))); }
      catch { /* 无权访问时跳过 */ }
    }
    this.state = `已索引 ${this.folders.length} 个文件夹`;
  }
  removeArchives(paths: string[]) {
    this.folders = this.folders.filter(folder => !paths.some(archive => insideRoot(folder.path, archive)));
    if (this.state !== '正在扫描目录') this.state = `已索引 ${this.folders.length} 个文件夹`;
  }
  query(text: string, limit = 250): FolderResult[] {
    const q = text.trim().normalize('NFC').toLocaleLowerCase();
    if (!q) return this.folders.slice(0, limit);
    return this.folders.filter(f => `${f.name} ${f.path}`.normalize('NFC').toLocaleLowerCase().includes(q)).slice(0, limit);
  }
}
