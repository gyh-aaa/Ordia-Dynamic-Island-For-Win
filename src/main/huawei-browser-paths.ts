import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HuaweiBrowserOption } from '../shared/types';

const installations = [
  { id: 'chrome', name: 'Google Chrome', location: 'Google/Chrome/Application/chrome.exe' },
  { id: 'edge', name: 'Microsoft Edge', location: 'Microsoft/Edge/Application/msedge.exe' },
  { id: 'brave', name: 'Brave', location: 'BraveSoftware/Brave-Browser/Application/brave.exe' },
  { id: 'vivaldi', name: 'Vivaldi', location: 'Vivaldi/Application/vivaldi.exe' },
  { id: 'chromium', name: 'Chromium', location: 'Chromium/Application/chrome.exe' },
] as const;

function installRoots() {
  return [
    process.env.ProgramW6432,
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LOCALAPPDATA,
    path.join(os.homedir(), 'AppData', 'Local'),
  ].filter((root): root is string => !!root && path.isAbsolute(root));
}

function installationFor(executablePath: string) {
  const normalized = executablePath.replace(/\\/g, '/').toLowerCase();
  return installations.find(browser => normalized.endsWith('/' + browser.location.toLowerCase()))
    ?? installations.find(browser => path.basename(browser.location) === path.basename(executablePath).toLowerCase());
}

async function isFile(file: string) {
  return fs.stat(file).then(stat => stat.isFile(), () => false);
}

export async function listHuaweiBrowsers(roots = installRoots()): Promise<HuaweiBrowserOption[]> {
  const options = new Map<string, HuaweiBrowserOption>();
  const candidates = await Promise.all(installations.flatMap(browser => roots.map(async root => {
    const executablePath = path.join(root, browser.location);
    return await isFile(executablePath) ? { name: browser.name, executablePath } : undefined;
  })));
  for (const candidate of candidates) {
    if (candidate) options.set(candidate.executablePath.toLowerCase(), candidate);
  }
  return [...options.values()];
}

export async function resolveHuaweiBrowser(executablePath?: string, roots?: string[]): Promise<HuaweiBrowserOption> {
  if (!executablePath) {
    const [detected] = await listHuaweiBrowsers(roots);
    if (detected) return detected;
    throw new Error('未检测到可用的 Chromium 浏览器，请在设置 → 华为自动化浏览器选择已安装的浏览器');
  }
  if (!path.isAbsolute(executablePath) || path.extname(executablePath).toLowerCase() !== '.exe') {
    throw new Error('请选择 Chromium 浏览器的 .exe 程序文件');
  }
  const fileName = path.basename(executablePath);
  if (/^(firefox|iexplore|safari)\.exe$/i.test(fileName)) {
    throw new Error('请选择 Chromium 浏览器，例如 Microsoft Edge 或 Google Chrome');
  }
  if (!(await isFile(executablePath))) throw new Error('找不到已选择的浏览器，请在设置 → 华为自动化浏览器重新选择');
  return { name: installationFor(executablePath)?.name ?? fileName, executablePath };
}

export function huaweiProfileDirectory(root: string, executablePath: string) {
  const browser = installationFor(executablePath);
  // Reuse the Chrome profile from earlier versions so existing sessions and local drafts remain available.
  if (browser?.id === 'chrome') return path.join(root, '.theme-studio-profile');
  const suffix = browser?.id ?? crypto.createHash('sha256').update(executablePath.toLowerCase()).digest('hex').slice(0, 12);
  return path.join(root, `.theme-studio-profile-${suffix}`);
}
