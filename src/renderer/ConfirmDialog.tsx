import { useId, useLayoutEffect, useRef, useState } from 'react';
import { importPreferences, radiusLabels, type HuaweiImportPreference, type HuaweiRadiusMode } from '../shared/types';
import { Icon } from './icons';

export type Confirmation = {
  title: string;
  detail: string;
  confirmLabel: string;
} & (
  | { importPreference: HuaweiImportPreference; onConfirm: (mode: HuaweiRadiusMode) => void | Promise<void> }
  | { importPreference?: undefined; onConfirm: () => void | Promise<void> }
);

export function ConfirmDialog({ request, onDismiss }: { request: Confirmation; onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const detailId = useId();
  const [mode, setMode] = useState<HuaweiRadiusMode>('auto');

  useLayoutEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} className="confirmDialog" aria-labelledby={titleId} aria-describedby={detailId}
    onClose={event => {
      const confirmed = event.currentTarget.returnValue === 'confirm';
      onDismiss();
      if (!confirmed) return;
      if (request.importPreference) void request.onConfirm(mode);
      else void request.onConfirm();
    }}>
    <form method="dialog">
      <span className="settingGlyph"><Icon name={request.importPreference ? 'upload' : 'archive'} /></span>
      <h2 id={titleId}>{request.title}</h2>
      <p id={detailId}>{request.detail}</p>
      {request.importPreference && <>
        <p className="importHint"><strong>{importPreferences[request.importPreference].label}</strong>
          {importPreferences[request.importPreference].detail}</p>
        <details className="radiusOptions" open={request.importPreference !== 'prefer-hwt'}>
        <summary>新建卡片时裁剪圆角 · {radiusLabels[mode]}</summary>
        <div>{(Object.keys(radiusLabels) as HuaweiRadiusMode[]).map(value =>
          <label key={value}><input type="radio" name="radius" value={value} checked={mode === value}
            onChange={() => setMode(value)} />{radiusLabels[value]}</label>
        )}</div>
        <p>{mode === 'auto' ? '只检查第一张卡片的底图，确认铺满后整套裁剪。'
          : mode === 'always' ? '整套卡片都使用华为圆角裁剪。' : '整套卡片均保留原始轮廓。'}</p>
        </details>
        {request.importPreference !== 'cards' && <p className="hwtNote">直接导入 HWT 时保留原包设置。</p>}
      </>}
      <footer className="confirmActions">
        <button className="secondary" value="cancel" autoFocus>取消</button>
        <button className="primary" value="confirm">{request.confirmLabel}</button>
      </footer>
    </form>
  </dialog>;
}
