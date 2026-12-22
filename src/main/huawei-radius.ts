import fs from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright-core';
import type { HuaweiRadiusMode } from '../shared/types';
import type { HuaweiSource } from './huawei-source';

type Decision = { clip: boolean; reason: string };
type Background = { src: string } | { reason: string };

// This function runs in the same DOMParser pass that validates the card XML.
function inspectCard({ xml, inspect }: { xml: string; inspect: boolean }): Background | null {
  if (/<!DOCTYPE/i.test(xml)) return null;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (root?.localName !== 'Widget' || doc.querySelector('parsererror')) return null;
  if (!inspect) return { reason: '' };
  const unknown = { reason: '底图不确定，请核对' };
  const images = Array.from(root.children).filter(el => el.localName === 'Image');
  const background = images.find(el =>
    /(?:^|[/_])(?:background|bg|背景|底图)(?:[_.]|$)/i.test(el.getAttribute('src') ?? '') ||
    /^(背景图?|底图|background|bg)$/i.test(el.getAttribute('name') ?? ''));
  if (!background) return root.querySelector('Group Image, Rectangle, Rect') ? unknown : { reason: '无可识别底图' };
  const src = background.getAttribute('src');
  if (!src || background.children.length || Array.from(background.attributes).some(attr =>
    !['name', 'src', 'x', 'y', 'w', 'h', 'visibility', 'scaleType', 'alpha'].includes(attr.name))) return unknown;
  if (background.hasAttribute('scaleType') && background.getAttribute('scaleType') !== 'fill') return unknown;
  const visible = background.getAttribute('visibility')?.trim() ?? '1';
  const condition = /^eq\(\s*#(\w+)\s*,\s*([01])\s*\)$/.exec(visible);
  if (condition) {
    const variable = Array.from(root.children).find(el => el.localName === 'Var' && el.getAttribute('name') === condition[1]);
    const initial = variable?.getAttribute('expression')?.trim();
    if (initial !== '0' && initial !== '1') return unknown;
    if (initial !== condition[2]) return { reason: '底图默认隐藏' };
  } else if (visible !== '1' && visible !== 'true') return unknown;
  const alpha = Number(background.getAttribute('alpha') ?? 255);
  if (!Number.isFinite(alpha) || alpha <= 0) return unknown;
  const width = Number(root.getAttribute('screenWidth')), height = Number(root.getAttribute('screenHeight'));
  const x = Number(background.getAttribute('x')), y = Number(background.getAttribute('y'));
  const w = Number(background.getAttribute('w')), h = Number(background.getAttribute('h'));
  if (![width, height, x, y, w, h].every(Number.isFinite) || Math.min(width, height, w, h) <= 0) return unknown;
  if (x > 0 || y > 0 || x + w < width || y + h < height) return { reason: '底图未铺满' };
  return { src };
}

export async function prepareHuaweiCards(page: Page, source: HuaweiSource, mode: HuaweiRadiusMode,
  decodeBitmap: (bytes: Buffer) => Buffer): Promise<Decision> {
  let first: Background | undefined;
  for (const [index, card] of source.cards.entries()) {
    const inspect = index === 0 && mode === 'auto';
    const result = await page.evaluate(inspectCard, { xml: card.xml, inspect });
    if (!result) throw new Error('卡片 XML 无法解析，请检查 manifest.xml');
    if (inspect) first = result;
  }
  if (mode !== 'auto') return { clip: mode === 'always', reason: '手动指定' };
  if (!first || 'reason' in first) return { clip: false, reason: first?.reason || '未找到底图' };
  // Only open files from the verified resource list, never arbitrary paths from XML.
  const file = first.src;
  if (!file.startsWith('res/') || !source.resources.includes(file)) return { clip: false, reason: '底图路径未确认，请核对' };
  const bitmap = decodeBitmap(await fs.readFile(path.join(source.resourceDirectory, file.slice(4))));
  if (!bitmap.length || bitmap.length % 4) return { clip: false, reason: '底图无法解码，请核对' };
  // NativeImage exposes BGRA on Windows. Even a 1×1 solid fill can cover the entire card.
  for (let i = 3; i < bitmap.length; i += 4) {
    if (bitmap[i] === 0) return { clip: false, reason: '底图有透明区域' };
  }
  return { clip: true, reason: '底图铺满' };
}
