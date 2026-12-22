import path from 'node:path';
import crypto from 'node:crypto';
import { Group, Prepared } from '../shared/types';

const reserved = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i;
export function safeSegment(input: string, max = 58): string {
  let s = input.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g, '＿').replace(/[. ]+$/g, '').trim();
  if (!s || s === '.' || s === '..') s = '未命名';
  if (reserved.test(s)) s = `_${s}`;
  if (s.length > max) s = `${s.slice(0, max - 10)}-${crypto.createHash('sha256').update(s).digest('hex').slice(0, 8)}`;
  return s;
}
export function archiveRelative(group: Group, prepared: Pick<Prepared, 'folderName'>): string {
  const producer = group.producer || group.owner || '未知制作人';
  return path.join(safeSegment(producer), safeSegment(group.title), safeSegment(prepared.folderName, 90));
}
export function insideRoot(candidate: string, root: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}
export function validateZipPath(name: string): string {
  if (!name || name.includes('\\') || name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.includes('\0')) throw new Error(`ZIP 路径不安全：${name}`);
  const directory = name.endsWith('/');
  const parts = name.replace(/\/$/, '').split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || p.length > 180 || /[<>:"|?*\x00-\x1f]/.test(p) || /[. ]$/.test(p) || reserved.test(p)))
    throw new Error(`ZIP 路径不安全：${name}`);
  if (name.length > 230) throw new Error(`ZIP 路径过长：${name}`);
  return parts.join('/') + (directory ? '/' : '');
}
export function normalizeZipKey(name: string): string { return name.replace(/\/$/, '').normalize('NFC').toLocaleLowerCase('en-US'); }
