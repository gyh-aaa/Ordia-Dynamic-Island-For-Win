import { setTimeout as delay } from 'node:timers/promises';
import { BrowserContext, Locator, Page, chromium } from 'playwright-core';
import { HuaweiBrowserOption } from '../shared/types';
import { huaweiProfileDirectory } from './huawei-browser-paths';
import { HuaweiCardSize, HuaweiCardSource, HuaweiSource } from './huawei-source';

const origin = 'https://themestudio.cloud.huawei.com.cn';
const serviceOrigin = 'https://studio-drcn.theme.dbankcloud.com';
const projectsUrl = `${origin}/#/projects`;
const createPath = '/themes-studio-service/v1/service/work/create';
const controlsTimeout = 20_000;
const projectIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const newWorkLabel = /^(新建作品|New(?: Works?)?)$/i;

export function parseHuaweiProjectUrl(input: string): string | undefined {
  try {
    const url = new URL(input);
    if (url.origin === origin && url.pathname === '/' && !url.username && !url.password) {
      const id = url.hash.match(/^#\/project\/([^/?#]+)(?:\?.*)?$/)?.[1];
      if (id && projectIdPattern.test(id)) return id;
    }
  } catch { /* The browser may still be at about:blank. */ }
}

export function huaweiProjectUrl(id: string): string {
  if (!projectIdPattern.test(id)) throw new Error('华为作品编号格式不正确');
  return `${origin}/#/project/${id}`;
}

export function huaweiTitle(title: string): string {
  const cleaned = title.normalize('NFC').replace(/[^\p{Script=Han}A-Za-z0-9_ ]/gu, '_').trim();
  return (cleaned.slice(0, 32).trim() || '华为百变卡片');
}

type CreateCheckpoint = (pending: boolean, id?: string) => Promise<void>;
const duplicateWorkName = /名称已被使用|作品名称不允许重复|作品名称重复|已存在同名|the title of the work has been used/i;

function duplicateWorkNameError(title: string) {
  return new Error(`华为已有同名作品「${title}」。请先在 Theme Studio 处理同名作品，再重新上传。`);
}

export class ThemeStudioBrowser {
  private context?: BrowserContext;
  private opening?: Promise<BrowserContext>;
  private sessionKey?: string;
  private tab?: Page;

  async open(profileRoot: string, browser: HuaweiBrowserOption): Promise<Page> {
    const profileDir = huaweiProfileDirectory(profileRoot, browser.executablePath);
    const sessionKey = `${profileDir}\0${browser.executablePath}`.toLowerCase();
    if ((this.context || this.opening) && this.sessionKey !== sessionKey) await this.close();
    if (!this.context) {
      if (!this.opening) {
        this.sessionKey = sessionKey;
        this.opening = chromium.launchPersistentContext(profileDir, {
          executablePath: browser.executablePath, headless: false, locale: 'zh-CN', viewport: null,
        }).then(context => {
          context.setDefaultTimeout(controlsTimeout);
          context.on('close', () => {
            if (this.context === context) {
              this.context = undefined;
              this.tab = undefined;
            }
          });
          this.context = context;
          return context;
        }).finally(() => { this.opening = undefined; });
      }
      await this.opening.catch(error => {
        throw new Error(`无法启动 ${browser.name}，请在设置中检查浏览器选择`, { cause: error });
      });
    }
    const context = this.context;
    if (!context) throw new Error('浏览器已关闭，可重试打开');
    if (!this.tab || this.tab.isClosed()) this.tab = context.pages()[0] ?? await context.newPage();
    await this.tab.bringToFront();
    return this.tab;
  }

  async close() {
    await this.opening?.catch(() => {});
    await this.context?.close();
  }

  async showProject(profileRoot: string, browser: HuaweiBrowserOption, id: string) {
    const page = await this.open(profileRoot, browser);
    if (parseHuaweiProjectUrl(page.url()) !== id) await page.goto(huaweiProjectUrl(id), { waitUntil: 'domcontentloaded' });
  }

  async waitForLogin(page: Page, onWait: () => Promise<void>): Promise<Page> {
    const context = page.context();
    await page.goto(projectsUrl, { waitUntil: 'domcontentloaded' });
    const login = page.getByText(/^(登录|Login|Sign in|立即登录)$/i);
    const loadingDeadline = Date.now() + controlsTimeout;
    let waiting = false;
    const loginDeadline = Date.now() + 5 * 60_000;
    while (context.pages().length > 0 && Date.now() < loginDeadline) {
      for (const candidate of context.pages()) {
        const url = new URL(candidate.url());
        if (url.origin === origin && url.hash.startsWith('#/projects')
          && await candidate.getByRole('button', { name: newWorkLabel }).isVisible().catch(() => false)) {
          this.tab = candidate;
          await candidate.bringToFront();
          return candidate;
        }
      }
      if (page.isClosed()) page = context.pages()[0];
      if (!page) break;
      const url = new URL(page.url());
      if (!waiting && (url.origin !== origin || /login|auth/i.test(url.hash) || await login.first().isVisible())) {
        waiting = true;
        await onWait();
      }
      if (!waiting && Date.now() > loadingDeadline) throw new Error('无法打开 Theme Studio 作品列表，请检查网络和网站状态');
      await delay(500);
    }
    throw new Error(!context.pages().length ? '浏览器窗口已关闭，可重试继续' : '等待华为登录超时，请重试继续');
  }

  async importHwt(page: Page, file: string, checkpoint: CreateCheckpoint, onPrompt: () => Promise<void>) {
    if (!page.url().startsWith(projectsUrl)) throw new Error('请回到 Theme Studio 的作品列表');
    const button = page.getByRole('button', { name: /^(导入作品|Import)$/i });
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: controlsTimeout }),
      button.click(),
    ]).catch(error => { throw new Error('无法从「导入作品」打开 HWT 文件选择器', { cause: error }); });
    if (!file.endsWith('.hwt')) {
      await chooser.element().evaluate(element => {
        const input = element as HTMLInputElement;
        input.addEventListener('change', () => {
          const [original] = [...(input.files ?? [])];
          if (!original) return;
          const transfer = new DataTransfer();
          transfer.items.add(new File([original], original.name.replace(/\.hwt$/i, '.hwt'),
            { type: original.type, lastModified: original.lastModified }));
          input.files = transfer.files;
        }, { capture: true, once: true });
      });
    }
    await checkpoint(true);
    await chooser.setFiles(file);

    const prompt = page.getByText(/^(导入提示|Import prompt)$/i).first();
    const proceed = page.getByRole('button', { name: /^(继续导入|Continue(?: to)? import)$/i }).first();
    const deadline = Date.now() + 180_000;
    let prompted = false;
    let clearedAt: number | undefined;
    while (!page.isClosed() && Date.now() < deadline) {
      const id = parseHuaweiProjectUrl(page.url());
      if (id) {
        const project = await this.enterProject(page, id);
        const title = (await project.locator('.top-bar .project-title').textContent())!.trim();
        await checkpoint(false, id);
        return { id, title };
      }
      if (await prompt.isVisible()) {
        if (await proceed.isVisible() && await proceed.isEnabled()) {
          if (!prompted) { prompted = true; await onPrompt(); }
        } else if (await page.getByText(/以下资源包存在问题|The following resource packages have issues/i).first().isVisible()) {
          await checkpoint(false);
          throw new Error('Theme Studio 拒绝导入该 HWT，请查看浏览器里的导入提示');
        }
      }
      const input = page.locator('input[type="file"][accept=".hwt"]');
      if (await input.count() && await input.evaluate(element => !(element as HTMLInputElement).files?.length)) {
        clearedAt ??= Date.now();
        if (Date.now() - clearedAt > 10_000) throw new Error('Theme Studio 未打开导入后的作品，请核对导入结果');
      } else clearedAt = undefined;
      await delay(300);
    }
    throw new Error('未确认 HWT 导入完成，请先核对华为作品列表');
  }

  async createProject(page: Page, title: string, source: HuaweiSource, checkpoint: CreateCheckpoint): Promise<string> {
    if (!page.url().startsWith(projectsUrl)) throw new Error('请回到 Theme Studio 的作品列表后重试');
    await page.getByRole('button', { name: newWorkLabel }).click();
    const form = page.locator('.new-project-area:visible');
    await form.locator('.work-type-select').first().click();
    await page.locator('.work-type-select-option:visible').getByText(/^(百变卡片|Customizable Widget)$/).click();
    await form.getByPlaceholder(/输入作品名称|Enter the title of the work/i).fill(title);
    await form.getByText(`HarmonyOS ${source.specVersion}`, { exact: true }).click();

    const previousProjects = new Set(page.context().pages().map(tab => parseHuaweiProjectUrl(tab.url())));
    await checkpoint(true);
    const responsePromise = page.waitForResponse(response => {
      const url = new URL(response.url());
      if (url.origin !== serviceOrigin || url.pathname !== createPath || response.request().method() !== 'POST') return false;
      const data = response.request().postDataJSON();
      return data?.projectName === title && data?.projectType === '600002' && data?.specVersion === source.specVersion;
    }, { timeout: controlsTimeout }).catch(() => undefined);
    await form.locator('.but-confirm').click();
    const formErrors = form.locator('.el-form-item__error:visible');
    const response = await Promise.race([
      responsePromise,
      formErrors.first().waitFor({ state: 'visible', timeout: controlsTimeout }).then(() => undefined, () => undefined),
    ]);
    if (!response) {
      const validation = (await formErrors.allTextContents()).join('、').trim();
      if (validation) {
        await checkpoint(false);
        if (duplicateWorkName.test(validation)) throw duplicateWorkNameError(title);
        throw new Error(`华为作品创建表单未通过校验：${validation}`);
      }
      const alreadyNavigated = page.context().pages().map(tab => parseHuaweiProjectUrl(tab.url()))
        .filter((id): id is string => !!id && !previousProjects.has(id));
      if (alreadyNavigated.length === 1) {
        const target = page.context().pages().find(tab => parseHuaweiProjectUrl(tab.url()) === alreadyNavigated[0])!;
        if (await target.locator('.top-bar .project-title').textContent({ timeout: 2000 }).catch(() => null) === title) {
          await checkpoint(false, alreadyNavigated[0]);
          return alreadyNavigated[0];
        }
      }
      throw new Error('未能确认华为是否创建了作品，请核对创建结果');
    }
    const result = await response.json();
    if (response.ok() && typeof result?.returnCode === 'string' && result.returnCode !== '0') {
      await checkpoint(false);
      if (typeof result.returnInfo === 'string' && duplicateWorkName.test(result.returnInfo)) throw duplicateWorkNameError(title);
      throw new Error(`华为拒绝创建作品（${result.returnCode}）`);
    }
    const id: unknown = result?.projectInfo?.projectId;
    if (!response.ok() || result?.returnCode !== '0' || typeof id !== 'string' || !projectIdPattern.test(id)) {
      throw new Error('华为返回的创建结果无法确认，请核对作品列表');
    }
    await checkpoint(false, id);
    return id;
  }

  async enterProject(page: Page, id: string, title?: string, followCreation = false): Promise<Page> {
    let target = page.context().pages().find(tab => parseHuaweiProjectUrl(tab.url()) === id);
    if (followCreation && !target) {
      const deadline = Date.now() + 12_000;
      while (!target && Date.now() < deadline) {
        await delay(250);
        target = page.context().pages().find(tab => parseHuaweiProjectUrl(tab.url()) === id);
      }
    }
    if (!target) {
      target = page;
      await target.goto(huaweiProjectUrl(id), { waitUntil: 'domcontentloaded' });
    }
    this.tab = target;
    await target.bringToFront();
    await target.locator('.top-bar .project-title').waitFor({ state: 'visible' });
    const shownTitle = (await target.locator('.top-bar .project-title').textContent())?.trim();
    if (parseHuaweiProjectUrl(target.url()) !== id || !shownTitle || (title !== undefined && shownTitle !== title)) {
      throw new Error('打开的华为作品与任务名称或编号不一致');
    }
    return target;
  }
}

const sceneLabels = {
  largeSingle: /^(单卡\s*[-－–]\s*大卡|Single Card\s*[-–]\s*Big Card)$/i,
  middleSingle: /^(单卡\s*[-－–]\s*中卡|Single Card\s*[-–]\s*Medium Card)$/i,
  suit: /^(卡片套装|Card Sets)$/i,
};
type HuaweiScene = keyof typeof sceneLabels;

export function huaweiSceneFor(cards: readonly HuaweiCardSource[]): HuaweiScene {
  if (cards.length !== 1) return 'suit';
  if (cards[0].size === '4*4') return 'largeSingle';
  if (cards[0].size === '2*4') return 'middleSingle';
  return 'suit';
}

function widgetTabs(page: Page, scene: HuaweiScene) {
  return page.locator(`.tabs-wrapper .tabs.${scene}:visible`);
}

export async function selectHuaweiScene(page: Page, scene: HuaweiScene) {
  const tabs = widgetTabs(page, scene);
  if (!(await tabs.isVisible())) {
    await page.locator('li.item .content:visible').getByText(sceneLabels[scene]).click();
  }
  await tabs.waitFor({ state: 'visible' });
}

const confirmButton = /^(确定|确认|Confirm|OK)$/i;
const modifyLabel = /^(修改名称(?:和尺寸)?|Modify widget name(?: and size)?)$/i;

function namedCards(tabs: Locator, name: string, size: HuaweiCardSize) {
  return tabs.locator('.tab').filter({ has: tabs.page().getByText(`${name}-${size}`, { exact: true }) });
}

function templateCard(tabs: Locator, size: HuaweiCardSize) {
  return namedCards(tabs, '新建百变卡片', size).or(namedCards(tabs, 'New customizable widget', size));
}

function activeCard(card: Locator) {
  return card.and(card.page().locator('.tab-wrapper.active .tab'));
}

async function activateCard(card: Locator) {
  const editor = card.page().locator('.editor-body .cm-content[contenteditable="true"]:visible');
  await card.click();
  await activeCard(card).waitFor({ state: 'visible' });
  await editor.waitFor({ state: 'visible' });
  // The active tab style can change before CodeMirror replaces the previous document.
  await delay(180);
  return editor;
}

async function setCardSize(modal: Locator, size: HuaweiCardSize) {
  const control = modal.locator('.size-selector');
  if (!await control.isVisible() || await control.evaluate(el =>
    el.matches('.is-disabled, [aria-disabled="true"]') || !!el.querySelector('input:disabled'))) return false;
  if (await control.getByText(size, { exact: true }).isVisible()) return true;
  await control.click();
  const option = modal.page().getByRole('option', { name: size, exact: true });
  const available = await option.waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false);
  if (!available || !await option.isEnabled() || await option.evaluate(el => el.classList.contains('is-disabled'))) {
    await modal.page().keyboard.press('Escape');
    return false;
  }
  await option.click();
  return control.getByText(size, { exact: true }).waitFor({ state: 'visible', timeout: 2000 })
    .then(() => true, () => false);
}

async function confirmCard(modal: Locator, title: string | undefined, clip: boolean) {
  if (title !== undefined) await modal.locator('.widget-name input').fill(title);
  const row = modal.locator('.el-form-item').filter({ hasText: /裁剪圆角|Rounded corners/i });
  const label = row.locator('label').filter({ hasText: clip ? /^\s*(是|Yes)\s*$/i : /^\s*(否|No)\s*$/i });
  await label.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {
    throw new Error('未找到华为卡片的裁剪圆角选项，请检查编辑器');
  });
  const radio = label.locator('input[type="radio"]');
  if (!await radio.isChecked()) await label.click();
  if (!await radio.isChecked()) throw new Error('华为编辑器未选中指定的圆角设置');
  await modal.getByRole('button', { name: confirmButton }).click();
  await modal.waitFor({ state: 'hidden' });
}

type CardTarget = HuaweiCardSource & { tab: Locator; previousName?: string };

async function openHuaweiCard(tabs: Locator, scene: HuaweiScene, title: string, target: CardTarget, clip: boolean) {
  const { size, tab, previousName } = target;
  const page = tabs.page();
  const legacy = previousName && previousName !== title ? namedCards(tabs, previousName, size) : undefined;
  const template = templateCard(tabs, size);
  let edit = await tab.count() ? tab : await legacy?.count() === 1 ? legacy : await template.count() === 1 ? template : undefined;
  const existing = tabs.locator('.tab');
  const modal = page.locator('.widget-modal:visible');
  let keepName = false;
  if (!edit && scene !== 'suit' && await existing.count()) {
    if (await existing.count() !== 1 || !(await existing.locator('.text').textContent())?.trim().endsWith(`-${size}`)) {
      throw new Error('单卡编辑区已有其他尺寸的卡片，请核对华为作品');
    }
    edit = existing;
    keepName = true;
  }
  if (edit) {
    await activateCard(edit);
    await edit.locator('.modify').click();
    await page.locator('.widget-popup:visible').getByText(modifyLabel).click();
  } else {
    await tabs.locator('.add-wrapper:not(.hidden) > .add').click();
    await modal.locator('.widget-name input').waitFor({ state: 'visible' });
    if ((scene === 'suit' || await modal.locator('.size-selector').isVisible()) && !await setCardSize(modal, size)) {
      throw new Error(`新建卡片无法选择尺寸 ${size}`);
    }
  }
  await confirmCard(modal, keepName ? undefined : title, clip);
  return activateCard(keepName ? existing : tab);
}

// Only the first, uniquely named, untouched 4×4 template is eligible for resizing or deletion.
async function checkEmptyDefault(tabs: Locator, card: Locator) {
  if (await card.count() !== 1 || !await card.and(tabs.locator('.tab').first()).count()) {
    throw new Error('无法确认首张默认 4×4 卡片，已保留，请检查套装');
  }
  const editor = await activateCard(card);
  const xml = await readHuaweiXml(editor);
  if (!/^\s*(?:<\?xml\s+version="1\.0"\s+encoding="utf-8"\s*\?>\s*)?<Widget\s+screenWidth="1384"\s+screenHeight="1440"\s+frameRate="60"\s*>\s*<\/Widget>\s*$/i.test(xml)) {
    throw new Error('默认 4×4 卡片含有内容或模板已变化，已保留，请核对');
  }
}

async function tryResizeDefault(tabs: Locator, card: Locator, title: string, size: HuaweiCardSize, clip: boolean) {
  const page = tabs.page();
  await checkEmptyDefault(tabs, card);
  await card.locator('.modify').click();
  await page.locator('.widget-popup:visible').getByText(modifyLabel).click();
  const modal = page.locator('.widget-modal:visible');
  await modal.locator('.widget-name input').waitFor({ state: 'visible' });
  if (!await setCardSize(modal, size)) {
    await modal.getByRole('button', { name: /^(取消|Cancel)$/i }).click();
    await modal.waitFor({ state: 'hidden' });
    return false;
  }
  await confirmCard(modal, title, clip);
  await namedCards(tabs, title, size).waitFor({ state: 'visible' });
  return true;
}

async function removeEmptyDefault(tabs: Locator, card: Locator, assertProject: () => void) {
  const page = tabs.page();
  await checkEmptyDefault(tabs, card);
  assertProject();
  await activeCard(card).locator('.modify').click();
  await page.locator('.widget-popup:visible').getByText(/^(删除卡片|Delete widget)$/i).click();
  await page.getByText(/^(确认删除该卡片[？?]|Confirm to delete the widget\?)$/i).waitFor({ state: 'visible' });
  assertProject();
  await page.getByText(/^(确认删除|Confirm Delete)$/i).click();
  await card.waitFor({ state: 'detached' });
}

const folderInputId = 'archive-tool-huawei-folder';

async function selectMaterialFolder(page: Page, panel: Locator, directory: string) {
  // Theme Studio uses the native directory picker. Supply the selected res folder as browser File objects.
  const input = page.locator(`#${folderInputId}`);
  await page.evaluate(id => {
    const previous = document.getElementById(id);
    if (previous) previous.remove();
    const picker = document.createElement('input');
    picker.id = id;
    picker.type = 'file';
    picker.setAttribute('webkitdirectory', '');
    picker.hidden = true;
    document.body.append(picker);
  }, folderInputId);
  try {
    await input.setInputFiles(directory);
    await input.evaluate(element => {
      type Directory = {
        name: string;
        kind: 'directory';
        children: Map<string, Directory | { name: string; kind: 'file'; getFile: () => Promise<File> }>;
        entries: () => AsyncGenerator<[string, Directory | { name: string; kind: 'file'; getFile: () => Promise<File> }]>;
      };
      function folder(name: string): Directory {
        const children: Directory['children'] = new Map();
        return { name, kind: 'directory', children, async *entries() { yield* children; } };
      }
      const root = folder('res');
      const files = [...((element as HTMLInputElement).files ?? [])];
      if (!files.length) throw new Error('未读取到待上传的素材');
      for (const file of files) {
        const parts = file.webkitRelativePath.split('/');
        if (parts.shift() !== 'res' || parts.pop() !== file.name) throw new Error('浏览器读取的素材目录结构不正确');
        let parent = root;
        for (const part of parts) {
          let child = parent.children.get(part);
          if (!child) {
            child = folder(part);
            parent.children.set(part, child);
          }
          if (child.kind !== 'directory') throw new Error('素材文件和目录名称冲突');
          parent = child;
        }
        parent.children.set(file.name, { name: file.name, kind: 'file', getFile: async () => file });
      }
      const pickerWindow = window as Window & { showDirectoryPicker?: () => Promise<unknown> };
      const original = pickerWindow.showDirectoryPicker;
      const restore = () => {
        if (pickerWindow.showDirectoryPicker === pick) pickerWindow.showDirectoryPicker = original;
      };
      const pick = async () => {
        restore();
        element.setAttribute('data-picker-used', '');
        return root;
      };
      pickerWindow.showDirectoryPicker = pick;
      const timer = setTimeout(restore, 15_000);
      (element as HTMLElement & { restorePicker?: () => void }).restorePicker = () => { clearTimeout(timer); restore(); };
    });
    const menu = panel.locator('.search-upload-grop:visible');
    const folderOption = menu.locator('button.search-upload-file').filter({ has: page.locator('input[type="file"]') })
      .or(menu.getByRole('button', { name: /^(上传文件夹|Upload Folder)$/i }));
    try {
      if (!(await folderOption.isVisible())) await panel.locator('button.search-upload:visible').click({ timeout: 5000 });
      await folderOption.waitFor({ state: 'visible', timeout: 5000 });
      // The menu is positioned outside its trigger. Invoke the exact button so the site's self-click handler runs.
      await folderOption.evaluate(button => {
        if (!(button instanceof HTMLButtonElement) || button.disabled) throw new Error('素材文件夹按钮不可用');
        button.click();
      }, undefined, { timeout: 5000 });
    } catch (error) {
      throw new Error('无法触发华为素材管理中的「上传文件夹」按钮', { cause: error });
    }
    try {
      await input.and(page.locator('[data-picker-used]')).waitFor({ state: 'attached', timeout: 5000 });
    } catch (error) {
      throw new Error('网站未接收到 res 文件夹，请检查素材管理面板中是否有弹窗', { cause: error });
    }
  } finally {
    await input.evaluate(element => {
      (element as HTMLElement & { restorePicker?: () => void }).restorePicker?.();
      element.remove();
    }).catch(() => {});
  }
}

async function materialPaths(page: Page, expected: string[]): Promise<string[]> {
  const list = page.locator('.right-panel .vtl-list-wrap:visible');
  if (!(await list.count())) return [];
  return list.evaluate(async (element, paths) => {
    const files = new Set<string>();
    const seen = new Set<string>();
    const folders: string[] = [];
    const toExpand = new Set(paths.flatMap(file => {
      const parts = file.split('/');
      return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'));
    }));
    const nextPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const visibleRows = () => [...element.querySelectorAll<HTMLElement>('.tree-list-node')];
    const depth = (row: HTMLElement) => Math.round((parseInt(row.style.marginLeft, 10) || 0) / 12);
    element.scrollTop = 0;
    await nextPaint();
    for (let i = 0; i < 200; i++) {
      const rows = visibleRows();
      let expanded = false;
      for (let index = 0; index < rows.length; index++) {
        const row = rows[index];
        const name = row.querySelector('.tree-list-node-content > div:first-child')?.textContent?.trim();
        if (!name || seen.has(row.id)) continue;
        const level = depth(row);
        const itemPath = [...folders.slice(0, level), name].join('/');
        const leaf = row.classList.contains('tree-list-leaf-node');
        if (!leaf && toExpand.has(itemPath) && !(rows[index + 1] && depth(rows[index + 1]) > level)) {
          row.querySelector<HTMLElement>('.tree-list-caret')?.click();
          expanded = true;
        }
        seen.add(row.id);
        folders.length = level;
        if (leaf) files.add(itemPath);
        else folders.push(name);
        if (expanded) break;
      }
      if (files.size >= paths.length && paths.every(file => files.has(file))) break;
      if (expanded) { await nextPaint(); continue; }
      const before = element.scrollTop;
      element.scrollTop += Math.max(32, element.clientHeight - 100);
      if (element.scrollTop === before) break;
      await nextPaint();
    }
    element.scrollTop = 0;
    return [...files];
  }, expected);
}

export async function uploadHuaweiMaterials(page: Page, source: HuaweiSource) {
  if (!source.resources.length) return;
  const panel = page.locator('.right-panel:visible');
  await panel.locator('button.search-upload:visible').waitFor({ state: 'visible' }).catch(error => {
    throw new Error('未找到华为素材管理的上传入口', { cause: error });
  });
  const before = await materialPaths(page, source.resources);
  if (source.resources.every(file => before.includes(file))) return;
  await selectMaterialFolder(page, panel, source.resourceDirectory);
  const resFolder = panel.locator('.tree-list-tree-node').getByText('res', { exact: true });
  const overwrite = page.locator('.dialog-upload-folder-wrap:visible').getByRole('button', { name: /^(覆盖|Overwrite|Replace)$/i });
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await overwrite.isVisible()) await overwrite.click();
    if (await resFolder.isVisible() || await panel.locator('.vtl-list-wrap').isVisible()) {
      const after = await materialPaths(page, source.resources);
      if (source.resources.every(file => after.includes(file))) return;
    }
    if (await page.getByText(/上传成功.+失败|upload(?:ed)? unsuccessfully/i).first().isVisible()) {
      throw new Error('华为提示部分素材上传失败，请查看浏览器中的详情');
    }
    await delay(500);
  }
  throw new Error('素材树未出现完整的 res 文件，请检查浏览器中的上传结果');
}

async function readHuaweiXml(editor: Locator) {
  const xml = await editor.evaluate(element => {
    const content = element as HTMLElement & { cmView?: { rootView?: { view?: { state: { doc: { toString(): string } } } } } };
    return content.cmView?.rootView?.view?.state.doc.toString();
  });
  if (xml === undefined) throw new Error('无法读取华为代码编辑器，请检查页面是否加载完成');
  return xml;
}

async function pasteHuaweiXml(editor: Locator, xml: string) {
  if (await readHuaweiXml(editor) === xml) return;
  await editor.press('Control+a');
  await editor.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  }, xml);
  // Theme Studio debounces writes by 300 ms and resolves the active card when the timer runs.
  // Wait in the same browser event loop before switching tabs, even on the final card.
  await editor.evaluate(() => new Promise<void>(resolve => setTimeout(resolve, 650)));
  if (await readHuaweiXml(editor) !== xml) throw new Error('编辑器中的 XML 与本地文件不一致');
}

async function verifySuit(tabs: Locator, targets: CardTarget[], assertProject: () => void, extra?: Locator) {
  if (await tabs.locator('.tab').count() !== targets.length + (extra ? 1 : 0)) {
    throw new Error(`套装卡片数量不符，应有 ${targets.length} 张目标卡片，请检查多余或缺失的卡片`);
  }
  // Click through again after any repairs so a transient editor value cannot pass as a saved card.
  for (let pass = 0; pass < 2; pass++) {
    let repaired = false;
    if (targets.length === 1 && extra) await activateCard(extra);
    for (const [index, target] of targets.entries()) {
      assertProject();
      if (!await target.tab.count()) throw new Error(`未找到第 ${index + 1} 张卡片（${target.size}），请核对名称和尺寸`);
      const editor = await activateCard(target.tab);
      if (await readHuaweiXml(editor) === target.xml) continue;
      if (pass) throw new Error(`第 ${index + 1} 张卡片（${target.size}）补写后仍与本地 XML 不一致`);
      assertProject();
      await pasteHuaweiXml(editor, target.xml);
      repaired = true;
    }
    if (!repaired) return;
  }
}

async function saveHuaweiProject(page: Page, assertProject: () => void) {
  const button = page.locator('.top-bar .icon-warp').filter({
    has: page.locator('.status-wait, .status-saving, .status-cloud, .status-failed'),
  });
  // Save is ignored during a material upload or another save. Wait until it is actionable.
  await button.locator('.status-wait, .status-cloud, .status-failed').waitFor({ state: 'visible', timeout: 120_000 })
    .catch(() => { throw new Error('华为保存按钮未就绪，请核对素材上传和作品状态'); });
  assertProject();
  await button.click();
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    await delay(250);
    assertProject();
    if (await button.locator('.status-failed').isVisible()) throw new Error('华为提示保存失败，请检查网络或素材后继续上次上传');
    if (await button.locator('.status-cloud').isVisible()) {
      await delay(500);
      assertProject();
      if (await button.locator('.status-cloud').isVisible()) return;
    }
  }
  throw new Error('未确认华为作品已保存至云端，请在浏览器检查保存状态');
}

export async function importHuaweiCards(page: Page, source: HuaweiSource, title: string, previousTitle: string | undefined, clip: boolean,
  stage: (message: string) => Promise<void>, assertProject: () => void) {
  assertProject();
  const scene = huaweiSceneFor(source.cards);
  await selectHuaweiScene(page, scene);
  const tabs = widgetTabs(page, scene);
  await tabs.locator('.tab, .add-wrapper:not(.hidden) > .add').first().waitFor({ state: 'visible' });
  // Preserve archive positions for old numbered names and repeated sizes when resuming.
  const targets = source.cards.map(({ size, xml }, index) => {
    const suffix = `_${index + 1}`;
    const previousName = previousTitle && source.cards.length > 1
      ? `${previousTitle.slice(0, 32 - suffix.length).trimEnd()}${suffix}` : previousTitle;
    const occurrence = source.cards.slice(0, index).filter(card => card.size === size).length;
    return { size, xml: xml.replace(/\r\n?/g, '\n'), previousName, tab: namedCards(tabs, title, size).nth(occurrence) };
  });
  const large = targets.findIndex(card => card.size === '4*4');
  const template = templateCard(tabs, '4*4');
  const noLarge = scene === 'suit' && large < 0;
  if (large > 0) {
    const [firstLarge] = targets.splice(large, 1);
    targets.unshift(firstLarge);
  }
  let resized = false;
  if (noLarge && await template.count() && await tabs.locator('.tab').count() === 1) {
    await stage('调整默认 4×4 卡片尺寸');
    assertProject();
    resized = await tryResizeDefault(tabs, template, title, targets[0].size, clip);
  }

  for (const [index, target] of targets.entries()) {
    await stage(`导入卡片 ${index + 1}/${targets.length}`);
    assertProject();
    const editor = index === 0 && resized ? await activateCard(target.tab) : await openHuaweiCard(tabs, scene, title, target, clip);
    if (index === 0 && source.resources.length) {
      await stage('导入并核对素材');
      assertProject();
      await uploadHuaweiMaterials(page, source);
    }
    await stage(`写入并核对 XML ${index + 1}/${targets.length}`);
    assertProject();
    if (scene === 'suit' && !await activeCard(target.tab).count()) throw new Error('当前选中的卡片已变化，请重试');
    await pasteHuaweiXml(editor, target.xml);
  }

  if (scene === 'suit') {
    await stage('逐张复核套装卡片和 XML');
    const removeDefault = noLarge && await template.count() === 1;
    await verifySuit(tabs, targets, assertProject, removeDefault ? template : undefined);
    if (removeDefault) {
      await stage('删除多余的默认空白 4×4 卡片');
      await removeEmptyDefault(tabs, template, assertProject);
      await verifySuit(tabs, targets, assertProject);
    }
  }
  assertProject();
  await stage('保存并确认华为云端作品');
  await saveHuaweiProject(page, assertProject);
}

