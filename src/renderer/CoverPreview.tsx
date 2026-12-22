import { createContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { workCoverUrl } from '../shared/covers';
import type { Group } from '../shared/types';
import { Icon } from './icons';
import { platformName } from './task-status';
import './cover-preview.css';

type Preview = { paths: string[]; group: Group; serviceUrl: string };
export const PreviewContext = createContext<(preview: Preview) => void>(() => {});

// Hold a snapshot outside the paginated grids so a queue update cannot close the viewer.
export function PreviewProvider({ children }: { children: ReactNode }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  return <PreviewContext.Provider value={setPreview}>
    {children}
    {preview && <CoverPreview {...preview} dismiss={() => setPreview(null)} />}
  </PreviewContext.Provider>;
}

function CoverPreview({ group, serviceUrl, paths, dismiss }: Preview & { dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const many = paths.length > 1;
  const path = paths[index];
  const component = group.components.find(c => c && typeof c === 'object' && 'previewUrl' in c && c.previewUrl === path);
  const caption = component && typeof component === 'object' && 'name' in component && typeof component.name === 'string'
    ? component.name : path.includes('/components/') ? '组件' : '作品封面';
  const move = (step: number) => setIndex(i => (i + step + paths.length) % paths.length);
  useLayoutEffect(() => {
    const viewer = dialog.current!;
    viewer.showModal();
    // Retrying an image or disabling a zoom button can remove the focused control.
    const onKey = (event: KeyboardEvent) => {
      if (!viewer.open || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return <dialog ref={dialog} className="coverPreview" aria-label={`预览 ${group.title}`} onClose={dismiss}
    onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <header>
      <span>{platformName[group.platform]}</span><h2>{group.title}</h2>
      <button type="button" aria-label="关闭预览" title="关闭预览 (Esc)" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
    </header>
    {many && <>
      <button type="button" className="previewPrev" aria-label="上一张" onClick={() => move(-1)}><Icon name="chevron" /></button>
      <button type="button" className="previewNext" aria-label="下一张" onClick={() => move(1)}><Icon name="chevron" /></button>
    </>}
    <PreviewImage key={path} src={workCoverUrl(path, serviceUrl)} caption={caption} position={`${index + 1} / ${paths.length}`} />
  </dialog>;
}

const fit = { scale: 1, x: 0, y: 0 };
const maxScale = 6;
const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

function PreviewImage({ src, caption, position }: { src: string; caption: string; position: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [view, setView] = useState(fit);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const ready = status === 'ready';

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setView(fit));
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);

  function change(factor: number, dx = 0, dy = 0, anchorX = 0, anchorY = 0) {
    const img = image.current;
    if (!img || !ready) return;
    const { clientWidth: w, clientHeight: h, naturalWidth, naturalHeight } = img;
    const ratio = Math.min(w / naturalWidth, h / naturalHeight);
    setView(old => {
      const scale = Math.max(1, Math.min(maxScale, old.scale * factor));
      if (scale === 1) return fit;
      const project = (offset: number, anchor: number, delta: number, size: number, viewport: number) =>
        clamp(anchor + (offset - anchor) * scale / old.scale + delta, Math.max(0, (size * ratio * scale - viewport) / 2));
      return { scale, x: project(old.x, anchorX, dx, naturalWidth, w), y: project(old.y, anchorY, dy, naturalHeight, h) };
    });
  }

  return <>
    <div ref={stage} className={`previewStage${view.scale > 1 ? ' zoomed' : ''}`}
      onWheel={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        change(Math.exp(-event.deltaY * .002), 0, 0, event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2);
      }}
      onDoubleClick={() => view.scale === 1 ? change(2) : setView(fit)}
      onPointerDown={event => {
        if (event.button !== 0 || view.scale === 1) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }}
      onPointerMove={event => {
        const start = drag.current;
        if (start?.id !== event.pointerId) return;
        change(1, event.clientX - start.x, event.clientY - start.y);
        start.x = event.clientX;
        start.y = event.clientY;
      }}
      onLostPointerCapture={() => { drag.current = null; }}>
      <img key={attempt} ref={image} alt={caption} src={src} draggable={false} hidden={!ready}
        onLoad={() => setStatus('ready')} onError={() => setStatus('error')}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />
      {status === 'loading' && <p role="status">正在加载预览…</p>}
      {status === 'error' && <p role="status">预览加载失败 <button type="button" onClick={() => {
        setStatus('loading'); setAttempt(n => n + 1);
      }}>重试</button></p>}
    </div>
    <footer>
      <div aria-live="polite"><strong>{position}</strong><span>{caption}</span></div>
      <div className="previewZoom">
        <button type="button" aria-label="缩小" disabled={view.scale <= 1} onClick={() => change(.8)}><Icon name="minus" /></button>
        <button type="button" aria-label="适应窗口" title="适应窗口" onClick={() => setView(fit)}>{Math.round(view.scale * 100)}%</button>
        <button type="button" aria-label="放大" disabled={!ready || view.scale >= maxScale} onClick={() => change(1.25)}><Icon name="plus" /></button>
      </div>
      <span>滚轮缩放 · 放大后拖动</span>
    </footer>
  </>;
}
