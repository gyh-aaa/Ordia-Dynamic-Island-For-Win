import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { prepareHuaweiCards } from './huawei-radius';
import { listHuaweiBrowsers } from './huawei-browser-paths';
import { importHuaweiCards } from './huawei-browser';
import type { HuaweiCardSize, HuaweiSource } from './huawei-source';

const [installed] = await listHuaweiBrowsers();
const empty = '<?xml version="1.0" encoding="utf-8"?>\n<Widget screenWidth="1384" screenHeight="1440" frameRate="60">\n\n</Widget>';
const title = '测试套装';
type Saved = { name: string; size: HuaweiCardSize; xml: string };
const template: Saved = { name: '新建百变卡片', size: '4*4', xml: empty };
function source(...sizes: HuaweiCardSize[]): HuaweiSource {
  return {
    cards: sizes.map((size, i) => ({ size, xml: `<Widget id="${i}"/>` })),
    specVersion: '7.0', resources: [], resourceDirectory: '',
  };
}

describe.skipIf(!installed)('华为套装浏览器回归（本地模拟延迟保存）', () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch({ executablePath: installed.executablePath }); });
  afterAll(async () => { await browser?.close(); });

  async function fixture(options: { locked?: boolean; initial?: Saved[]; lose?: number; losses?: number; failCloud?: boolean; single?: boolean } = {}) {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await page.setContent(`
      <div class="top-bar"><button class="icon-warp"><span class="status-wait">保存</span></button></div>
      <div class="tabs-wrapper"><div class="tabs ${options.single ? 'largeSingle' : 'suit'}"><div id="list"></div>
        <div class="add-wrapper"><button class="add">+</button></div></div></div>
      <div class="editor-body"><div class="cm-content" contenteditable="true"></div></div>
      <div class="widget-popup" hidden><button id="edit">修改名称和尺寸</button><button id="delete">删除卡片</button></div>
      <div class="widget-modal" hidden><div class="widget-name"><input></div>
        <div class="el-form-item">裁剪圆角
          <label><input type="radio" name="radius" id="no" checked>否</label>
          <label><input type="radio" name="radius" id="yes">是</label>
        </div>
        <button class="size-selector"><span></span></button>
        <div id="options" hidden><div role="option">2*2</div><div role="option">2*4</div><div role="option">4*4</div></div>
        <button id="cancel">取消</button><button id="ok">确认</button></div>
      <div id="warning" hidden><span>确认删除该卡片？</span><button id="remove">确认删除</button></div>`);
    await page.evaluate(({ initial, locked, lose, losses = 1, failCloud }) => {
      const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
      const editor = get('.cm-content');
      const modal = get('.widget-modal');
      const popup = get('.widget-popup');
      const input = get('input') as HTMLInputElement;
      const selected = get('.size-selector span');
      const cards = initial;
      let active = 0, editing = false;
      const events: string[] = [];
      const settings: boolean[] = [];
      const cloud: string[][] = [];
      Object.assign(window, { cards, events, settings, cloud });
      get('.icon-warp').onclick = () => {
        cloud.push([...events]);
        get('.icon-warp span').className = 'status-saving';
        setTimeout(() => { get('.icon-warp span').className = failCloud ? 'status-failed' : 'status-cloud'; }, 350);
      };
      Object.assign(editor, { cmView: { rootView: { view: { state: { doc: { toString: () => editor.textContent } } } } } });
      // Model the editor reading the active index when its debounce expires.
      let pending: number;
      editor.onpaste = event => {
        event.preventDefault();
        const text = event.clipboardData!.getData('text/plain');
        editor.textContent = text;
        events.push('paste ' + active);
        clearTimeout(pending);
        pending = window.setTimeout(() => {
          if (active === lose && losses-- > 0) return;
          cards[active].xml = text;
          events.push('save ' + active);
        }, 300);
      };
      function render() {
        get('#list').replaceChildren();
        cards.forEach((card, index) => {
          const wrap = document.createElement('div');
          wrap.className = 'tab-wrapper' + (active === index ? ' active' : '');
          wrap.innerHTML = '<div class="tab"><span class="text"></span><button class="modify">编辑</button></div>';
          wrap.querySelector('.text')!.textContent = card.name + '-' + card.size;
          wrap.querySelector<HTMLElement>('.tab')!.onclick = () => {
            if (index !== active) { active = index; render(); }
          };
          wrap.querySelector<HTMLElement>('.modify')!.onclick = e => { e.stopPropagation(); popup.hidden = false; };
          get('#list').append(wrap);
        });
        editor.textContent = cards[active].xml;
      }
      function open(edit: boolean) {
        popup.hidden = true;
        editing = edit;
        (get(edit ? '#yes' : '#no') as HTMLInputElement).checked = true;
        input.value = edit ? cards[active].name : '';
        selected.textContent = edit ? cards[active].size : '4*4';
        get('.size-selector').hidden = edit && !!locked;
        modal.hidden = false;
      }
      get('.add').onclick = () => open(false);
      get('#edit').onclick = () => open(true);
      get('#cancel').onclick = () => { modal.hidden = true; };
      get('.size-selector').onclick = () => { get('#options').hidden = false; };
      for (const option of document.querySelectorAll<HTMLElement>('[role=option]')) {
        option.onclick = () => { selected.textContent = option.textContent; get('#options').hidden = true; };
      }
      get('#ok').onclick = () => {
        settings.push((get('#yes') as HTMLInputElement).checked);
        const card = { size: selected.textContent as HuaweiCardSize, name: input.value, xml: editing ? cards[active].xml : '<Widget/>' };
        if (editing) cards[active] = card;
        else active = cards.push(card) - 1;
        modal.hidden = true;
        render();
      };
      get('#delete').onclick = () => { popup.hidden = true; get('#warning').hidden = false; };
      get('#remove').onclick = () => {
        events.push('remove ' + active);
        cards.splice(active, 1);
        active = 0;
        get('#warning').hidden = true;
        render();
      };
      render();
    }, { initial: [template], ...options });
    return {
      page,
      run: (input: HuaweiSource, clip = false) => importHuaweiCards(page, input, title, options.initial ? title : undefined, clip,
        async () => {}, () => {}),
      result: () => page.evaluate(() => {
        const { cards, events, settings, cloud } = window as unknown as {
          cards: Saved[]; events: string[]; settings: boolean[]; cloud: string[][];
        };
        return { cards, events, settings, cloud };
      }),
    };
  }

  it('先写 4×4，复核时发现最后一张 4×2 漏存并补写，保持同尺寸顺序', async () => {
    const f = await fixture({ lose: 4 });
    const data = source('2*2', '2*2', '2*4', '2*4', '4*4');
    await f.run(data, true);
    const { cards, events, settings, cloud } = await f.result();
    expect(settings).toEqual([true, true, true, true, true]);
    expect(cloud).toEqual([events]);
    expect(cards).toEqual([4, 0, 1, 2, 3].map(i => ({ ...data.cards[i], name: title })));
    expect(events.filter(s => s === 'paste 4')).toHaveLength(2);
    expect(events.slice(0, 2)).toEqual(['paste 0', 'save 0']);
    await f.page.close();
  }, 25000);

  it.each([false, true])('没有 4×4，优先调整默认卡片，锁定尺寸时最后删除（锁定 %s）', async locked => {
    const f = await fixture({ locked });
    const data = source('2*2', '2*4');
    await f.run(data);
    const { cards, events } = await f.result();
    expect(cards).toEqual(data.cards.map(card => ({ ...card, name: title })));
    expect(events.at(-1)).toBe(locked ? 'remove 0' : 'save 1');
    expect((await f.result()).settings).toEqual([false, false]);
    expect((await f.result()).cloud).toEqual([events]);
    await f.page.close();
  }, 15000);

  it('单张 2×2 在删除默认卡片前切回复核', async () => {
    const f = await fixture({ locked: true, lose: 1 });
    const data = source('2*2');
    await f.run(data);
    const { cards, events } = await f.result();
    expect(cards).toEqual([{ ...data.cards[0], name: title }]);
    expect(events).toEqual(['paste 1', 'paste 1', 'save 1', 'remove 0']);
    await f.page.close();
  }, 15000);

  it('续传旧编号套装时保留源文件下标，补齐空白卡片且不新增重复卡片', async () => {
    const data = source('2*4', '2*4', '4*4');
    const initial = [2, 0, 1].map(i => ({
      ...data.cards[i], name: title + '_' + (i + 1), xml: i === 1 ? '<Widget/>' : data.cards[i].xml,
    }));
    const f = await fixture({ initial });
    await f.run(data);
    const { cards, events } = await f.result();
    expect(cards).toEqual([2, 0, 1].map(i => ({ ...data.cards[i], name: title })));
    expect(events).toEqual(['paste 2', 'save 2']);
    await f.page.close();
  }, 15000);

  it('续传不删除已有内容的同名默认卡片', async () => {
    const data = source('2*2');
    const initial = [{ ...template, xml: '<Widget><Image/></Widget>' }, { ...data.cards[0], name: title }];
    const f = await fixture({ initial });
    await expect(f.run(data)).rejects.toThrow(/已保留/);
    expect((await f.result()).cards).toEqual(initial);
    await f.page.close();
  }, 10000);

  it('补写再次漏存时报告失败，保留默认卡片', async () => {
    const f = await fixture({ locked: true, lose: 2, losses: 2 });
    await expect(f.run(source('2*2', '2*4'))).rejects.toThrow(/补写后仍/);
    expect((await f.result()).cards[0]).toEqual(template);
    expect((await f.result()).cloud).toEqual([]);
    await f.page.close();
  }, 15000);

  it('单卡明确切换为不裁剪，云端保存失败时不能报告成功', async () => {
    const f = await fixture({ single: true, failCloud: true });
    await expect(f.run(source('4*4'))).rejects.toThrow(/保存失败/);
    expect((await f.result()).settings).toEqual([false]);
    expect((await f.result()).cloud).toHaveLength(1);
    await f.page.close();
  }, 10000);

  it('只判断首张底图，支持半透明、单像素、镂空、非满铺和手动覆盖，同时校验后续 XML', async () => {
    const page = await browser.newPage();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-radius-'));
    try {
      const data = source('2*2', '2*4', '4*4');
      const name = 'asset_background_5d73b988.png';
      data.resourceDirectory = dir;
      data.resources = ['res/' + name];
      await fs.writeFile(path.join(dir, name), 'fixture');
      const full = `<Widget screenWidth="100" screenHeight="200"><Var name="sq_c2" expression="0"/>
        <Image src="res/${name}" x="0" y="0" w="100" h="200" visibility="eq(#sq_c2,0)"/></Widget>`;
      for (const card of data.cards) card.xml = full;
      let reads = 0;
      const decode = () => { reads++; return Buffer.from([0, 0, 0, 25]); };
      expect((await prepareHuaweiCards(page, data, 'auto', decode)).clip).toBe(true);
      expect(reads).toBe(1);
      const hole = Buffer.alloc(36, 255);
      hole[19] = 0;
      expect((await prepareHuaweiCards(page, data, 'auto', () => hole)).clip).toBe(false);
      expect((await prepareHuaweiCards(page, data, 'auto', () => Buffer.alloc(4))).clip).toBe(false);
      expect((await prepareHuaweiCards(page, data, 'never', decode)).clip).toBe(false);
      for (const xml of [full.replace('x="0"', 'x="2"'), full.replace('expression="0"', 'expression="1"'),
        full.replace('asset_background', 'asset_foreground'), full.replace('res/', 'res/../'), '<Widget/>']) {
        data.cards[0].xml = xml;
        expect((await prepareHuaweiCards(page, data, 'auto', decode)).clip).toBe(false);
      }
      expect((await prepareHuaweiCards(page, data, 'always', decode)).clip).toBe(true);
      expect(reads).toBe(1);
      data.cards[2].xml = '<Widget>';
      await expect(prepareHuaweiCards(page, data, 'always', decode)).rejects.toThrow(/无法解析/);
    } finally {
      await page.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
