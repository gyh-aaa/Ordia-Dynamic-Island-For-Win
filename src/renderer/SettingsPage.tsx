import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { importPreferences, type HuaweiBrowserOption, type HuaweiImportPreference, type Settings } from '../shared/types';
import type { Confirmation } from './ConfirmDialog';
import { Icon } from './icons';
import type { Action } from './main';

type Certificate = { fingerprint: string; subject: string; issuer: string; validTo: string; hostValid: boolean };

export function SettingsPage({ settings, listError, action, confirm }: {
  settings: Settings; listError: string; action: Action; confirm: (request: Confirmation) => void;
}) {
  const [serviceDraft, setServiceDraft] = useState(settings.serviceUrl);
  const [cert, setCert] = useState<Certificate | null>(null);
  const [savingService, setSavingService] = useState(false);
  const preference = settings.huaweiImportPreference ?? 'ask';
  const [readingCertificate, setReadingCertificate] = useState(false);
  const isHttps = settings.serviceUrl.toLowerCase().startsWith('https:');

  async function saveService() {
    setCert(null);
    setSavingService(true);
    const address = serviceDraft.trim();
    const result = await action('serviceUrl', address, '服务地址已保存');
    if (result) setServiceDraft(address);
    setSavingService(false);
  }

  async function readCertificate() {
    setReadingCertificate(true);
    const result = await action('probe');
    if (result) setCert(result);
    setReadingCertificate(false);
  }

  return <section className="subpage settingsPage">
    <header className="pageHeader"><h1>设置</h1></header>
    <div className="settingsStack">
      <SettingSection icon="settings" title="桌面助手" detail="灵动岛、快捷键和剪贴板记录可独立使用。">
        <div className="settingInputRow">
          <button className="secondary" onClick={()=>action('desktop','settings')}>灵动岛设置</button>
          <button className="secondary" onClick={()=>action('desktop','shelf')}>文件暂存</button>
          <button className="secondary" onClick={()=>action('desktop','history')}>剪贴板</button>
        </div>
      </SettingSection>
      <SettingSection icon="folder" title="归档根目录" detail="按制作人、作品名和原始平台文件夹保存。同名新版本会附加短标识。">
        <div className="settingInputRow">
          <div className="pathDisplay"><Icon name="folder" /><span>{settings.archiveRoot || '尚未选择目录'}</span></div>
          <button className="secondary" onClick={() => action('chooseArchiveRoot')}>选择目录</button>
        </div>
      </SettingSection>
      <SettingSection icon="archive" title="原下载压缩包" detail="所有下载都会校验 ZIP。保留设置适用于之后的任务。">
        <label className="switchLabel">
          <span>保留原包 ZIP</span>
          <input type="checkbox" role="switch" checked={settings.retainZip}
            onChange={e => action('retainZip', e.target.checked, e.target.checked ? '后续归档会保留原下载 ZIP' : '后续归档将移除已解压的 ZIP')} />
        </label>
      </SettingSection>
      <SettingSection icon="upload" title="华为导入方式" detail="对之后发起的上传和重新上传生效。排队中和续传的任务沿用原选择。">
        <div className="importChoices" role="radiogroup" aria-label="华为导入方式">
          {(Object.keys(importPreferences) as HuaweiImportPreference[]).map(key =>
            <label key={key}><input type="radio" name="importPreference" value={key} checked={preference === key}
              onChange={() => action('setHuaweiImportPreference', key, '华为导入方式已保存')} />
              {importPreferences[key].label}</label>)}
        </div>
        <p className="muted">{importPreferences[preference].detail}</p>
      </SettingSection>
      <HuaweiBrowserSetting selected={settings.huaweiBrowserPath ?? ''} action={action} />
      <SettingSection icon="server" title="工作台服务">
        <form className="serviceForm" noValidate onSubmit={event => { event.preventDefault(); if (!savingService && !readingCertificate) void saveService(); }}>
          <label className="fieldLabel" htmlFor="service-url">服务地址（HTTP 或 HTTPS）</label>
          <div className="settingInputRow">
            <input id="service-url" type="url" spellCheck={false} autoComplete="url" placeholder="http://主机:端口" disabled={savingService}
              value={serviceDraft} onChange={event => setServiceDraft(event.target.value)} />
            <button className="primary" type="submit" disabled={savingService || readingCertificate}>{savingService ? '正在保存' : '保存地址'}</button>
          </div>
        </form>
        {listError && <p className="helpError">{listError}</p>}
        {isHttps && <div className="certBox">
          <div>
            <strong><Icon name="shield" />服务端证书</strong>
            <p>系统信任证书链时可直接连接。若证书未受信任，请先从管理员处独立核对 SHA-256 指纹，再固定到此服务地址。更换地址会清除固定值。</p>
          </div>
          <button className="secondary" disabled={readingCertificate || savingService} onClick={readCertificate}>
            {readingCertificate ? '正在读取' : '读取当前证书'}
          </button>
        </div>}
        {isHttps && cert && <div className="certPanel">
          <dl className="certDetails">
            <div><dt>证书主体</dt><dd>{cert.subject || '未知'}</dd></div>
            <div><dt>签发者</dt><dd>{cert.issuer || '未知'}</dd></div>
            <div><dt>有效期至</dt><dd>{cert.validTo}</dd></div>
            <div><dt>主机名</dt><dd>{cert.hostValid ? '匹配' : '不匹配，不能固定'}</dd></div>
            <div className="fingerprint"><dt>SHA-256 指纹</dt><dd><code>{cert.fingerprint.match(/.{1,2}/g)?.join(':')}</code></dd></div>
          </dl>
          <button className="primary" disabled={!cert.hostValid} onClick={() => confirm({
            title: '固定服务端证书',
            detail: '请确认你已通过管理员提供的独立渠道核对 SHA-256 指纹。确认后，应用将此证书固定到当前服务地址。',
            confirmLabel: '确认固定',
            onConfirm: async () => { await action('pin', cert.fingerprint, '证书已固定，正在重新连接'); },
          })}>已独立核对，固定证书</button>
        </div>}
        {isHttps && settings.pinnedFingerprint && <div className="pinActive">
          <span><Icon name="check" />已固定指纹 <code>{settings.pinnedFingerprint.slice(0, 9)}…</code></span>
          <button className="secondary" onClick={() => action('clearPin', undefined, '已清除固定指纹')}>清除</button>
        </div>}
        {!isHttps && <p className="muted">当前工作台使用 HTTP 明文连接。</p>}
      </SettingSection>
      <SettingSection icon="search" title="额外搜索目录" detail="本地查找会索引以下目录及归档根目录。">
        <button className="secondary" onClick={() => action('addSearchRoot')}><Icon name="folder" />添加目录</button>
        {settings.searchRoots.length ? <ul className="rootList">{settings.searchRoots.map(root => <li key={root}>
          <span><Icon name="folder" />{root}</span><button className="secondary" onClick={() => action('removeSearchRoot', root)}>移除</button>
        </li>)}</ul> : <p className="muted">尚未添加其他目录。</p>}
      </SettingSection>
    </div>
  </section>;
}

function HuaweiBrowserSetting({ selected, action }: { selected: string; action: Action }) {
  const [browsers, setBrowsers] = useState<HuaweiBrowserOption[] | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    window.archiveApi.call('listHuaweiBrowsers').then(browsers => {
      if (active) setBrowsers(browsers);
    }).catch(() => {
      if (active) setBrowsers([]);
    });
    return () => { active = false; };
  }, []);

  async function changeBrowser(executablePath?: string) {
    setSaving(true);
    if (executablePath === undefined) await action('chooseHuaweiBrowser');
    else await action('selectHuaweiBrowser', executablePath);
    setSaving(false);
  }

  const manual = selected && !browsers?.some(browser => browser.executablePath === selected);
  return <SettingSection icon="external" title="华为自动化浏览器"
    detail="使用已安装的 Chromium 浏览器。每种浏览器有独立的华为登录状态，首次使用时请登录。">
    <div className="settingInputRow">
      <select aria-label="华为自动化浏览器" value={selected} disabled={saving}
        onChange={event => void changeBrowser(event.target.value)}>
        <option value="">自动检测{browsers?.[0] ? `（${browsers[0].name}）` : ''}</option>
        {browsers?.map(browser => <option key={browser.executablePath} value={browser.executablePath}>{browser.name}</option>)}
        {manual && <option value={selected}>手动选择 · {selected.split(/[\\/]/).pop()}</option>}
      </select>
      <button className="secondary" disabled={saving} onClick={() => void changeBrowser()}>选择浏览器程序</button>
    </div>
    {selected ? <p className="muted browserExecutable">{selected}</p>
      : browsers?.length === 0 && <p className="muted">未检测到常见安装位置的浏览器。可手动选择浏览器程序。</p>}
  </SettingSection>;
}

function SettingSection({ icon, title, detail, children }: {
  icon: ComponentProps<typeof Icon>['name']; title: string; detail?: string; children: ReactNode;
}) {
  return <section className="settingSection">
    <div className="settingHeading">
      <span className="settingGlyph"><Icon name={icon} /></span>
      <div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
    </div>
    <div className="settingContent">{children}</div>
  </section>;
}
