import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { PreviewContext } from './CoverPreview';
import type { ArchiveRecord, Group, Job, Platform } from '../shared/types';
import { workCoverPaths, workCoverUrl } from '../shared/covers';
import { Icon } from './icons';
import { jobProgress, platformName } from './task-status';

export function WorkPagination({ page, pageCount, start, end, total, onPage, label = '作品' }: {
  label?: string;
  page: number;
  pageCount: number;
  start: number;
  end: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const visibleCount = Math.min(pageCount, 5);
  const firstPage = Math.max(1, Math.min(page - 2, pageCount - visibleCount + 1));
  const range = start === end ? start : `${start}–${end}`;
  return <div className="workPagination">
    <p className="workPageInfo" role="status">{pageCount > 1 ? `第 ${range} 项，共 ${total} 项` : `共 ${total} 项`}</p>
    {pageCount > 1 && <nav className="workPageControls" aria-label={`${label}分页`}>
      <button type="button" className="glassButton pagePrevious" aria-label="上一页" title="上一页" disabled={page === 1} onClick={() => onPage(page - 1)}>
        <Icon name="chevron" />
      </button>
      <div className="workPageNumbers">
        {Array.from({ length: visibleCount }, (_, i) => {
          const number = firstPage + i;
          return <button type="button" className="glassButton" key={number} aria-label={`第 ${number} 页`} aria-current={page === number ? 'page' : undefined}
            onClick={() => onPage(number)}>{number}</button>;
        })}
      </div>
      <label className={`filterSelect workPagePicker${pageCount > visibleCount ? ' workPagePickerAlways' : ''}`}>
        <select aria-label={`选择${label}页码`} value={page} onChange={event => onPage(Number(event.target.value))}>
          {Array.from({ length: pageCount }, (_, i) => <option key={i + 1} value={i + 1}>第 {i + 1} / {pageCount} 页</option>)}
        </select>
        <Icon name="chevron" />
      </label>
      <button type="button" className="glassButton pageNext" aria-label="下一页" title="下一页" disabled={page === pageCount} onClick={() => onPage(page + 1)}>
        <Icon name="chevron" />
      </button>
    </nav>}
  </div>;
}

export function WorkCard({ group, serviceUrl, listingRevision, archive, hasPreviousArchive, job, downloadDisabled, onDownload, onHuaweiUpload, onOpenHuawei, huaweiUploadLabel, onOpen, onVerify, onRedownload, onDelete }: {
  group: Group;
  serviceUrl: string;
  listingRevision?: string;
  archive?: ArchiveRecord;
  hasPreviousArchive: boolean;
  job?: Job;
  downloadDisabled: boolean;
  onDownload: () => void;
  onHuaweiUpload?: () => void;
  onOpenHuawei?: () => void;
  huaweiUploadLabel?: string;
  onOpen: () => void;
  onVerify: () => void;
  onRedownload: () => void;
  onDelete?: () => void;
}) {
  const active = job?.status === 'running' || job?.status === 'paused' || job?.status === 'queued';
  const producer = group.producer || group.owner;
  const details = [producer, `${group.components.length} 个组件`, `版本 ${group.versionKey}`].filter(Boolean).join(' · ');
  return <article className={`workCard ${active ? 'workActive' : ''}`}>
    <WorkVisual group={group} serviceUrl={serviceUrl} listingRevision={listingRevision}>
      {active && archive && <span className="cardStatus overlayStatus">{jobProgress(job).label}</span>}
    </WorkVisual>
    <div className="workBody">
      <h2 title={group.title} style={{display:'flex',alignItems:'center',gap:6}}><span style={{overflow:'hidden',textOverflow:'ellipsis',flex:1}}>{group.title}</span>
        <button title="记录日报" aria-label={'记录日报 '+group.title} style={{background:'transparent',border:0,color:'inherit',opacity:.7,cursor:'pointer',padding:2}} onClick={()=>window.archiveApi.call('reportWork',group.title).catch(e=>alert(e.message))}><Icon name="tasks"/></button></h2>
      <div className="workMeta">
        <span title={details}>{producer || `${group.components.length} 个组件`}</span>
        {archive ? (
          <div className="workActions">
            <button aria-label={`打开 ${group.title}`} onClick={onOpen}><Icon name="folder" />打开</button>
            {onDelete && <button className="archiveDelete" aria-label={`删除 ${group.title} 的本地归档`} onClick={onDelete} disabled={active}>删除</button>}
            <CardActions title={group.title} onStash={()=>window.archiveApi.call('stashArchive',archive.path).catch(e=>alert(e.message))} onVerify={onVerify} onRedownload={onRedownload} onHuaweiUpload={onHuaweiUpload} onOpenHuawei={onOpenHuawei} huaweiUploadLabel={huaweiUploadLabel} />
          </div>
        ) : active ? <span className="cardStatus">{jobProgress(job).label}</span> : (
          <div className="workActions">
            {job?.status === 'failed' && <span className="failureDot" title={job.error || '下载失败'} role="img" aria-label="下载失败" />}
            {onHuaweiUpload
              ? <CardActions title={group.title} onDownload={onDownload} onHuaweiUpload={onHuaweiUpload} onOpenHuawei={onOpenHuawei} huaweiUploadLabel={huaweiUploadLabel} disabled={downloadDisabled} />
              : <button aria-label={`下载 ${group.title}`} onClick={onDownload} disabled={downloadDisabled}><Icon name="tasks" />下载</button>}
            {onDelete && <button className="archiveDelete" aria-label={`删除 ${group.title} 的旧版归档`} onClick={onDelete}>删除</button>}
            {hasPreviousArchive && !downloadDisabled && <CardActions title={group.title} onRedownload={onRedownload} />}
          </div>
        )}
      </div>
    </div>
  </article>;
}

export function WorkVisual({ group, serviceUrl, listingRevision, children }: {
  group: Group; serviceUrl: string; listingRevision?: string; children?: ReactNode;
}) {
  const covers = workCoverPaths(group);
  return <div className={`workVisual theme-${group.platform}`}>
    <span className="platformChip">{platformName[group.platform]}</span>
    <WorkCover key={`${serviceUrl}|${listingRevision ?? ''}|${covers.join('|')}`} paths={covers} serviceUrl={serviceUrl} group={group} />
    {children}
  </div>;
}

function WorkCover({ paths, serviceUrl, group }: { paths: string[]; serviceUrl: string; group: Group }) {
  const preview = useContext(PreviewContext);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const path = paths[index];
  return <>
    {!loaded && <PackageMark platform={group.platform} />}
    {path && <img key={path} className={`workCover ${loaded ? 'loaded' : ''}`} src={workCoverUrl(path, serviceUrl)}
      alt="" loading="lazy" decoding="async" draggable={false} onLoad={() => setLoaded(true)}
      onError={() => { setLoaded(false); setIndex(index + 1); }} />}
    {loaded && <button type="button" className="coverTrigger" aria-label={`预览 ${group.title}`} aria-haspopup="dialog"
      onClick={() => preview({ paths: paths.slice(index), serviceUrl, group })}>
      <span><Icon name="expand" />{paths.length - index > 1 ? `${paths.length - index} 张` : '预览'}</span>
    </button>}
  </>;
}

function CardActions({ title, disabled, onVerify, onRedownload, onDownload, onHuaweiUpload, onOpenHuawei, huaweiUploadLabel, onStash }: {
  onStash?: () => void;
  title: string;
  disabled?: boolean;
  onVerify?: () => void;
  onRedownload?: () => void;
  onDownload?: () => void;
  onHuaweiUpload?: () => void;
  onOpenHuawei?: () => void;
  huaweiUploadLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        trigger.current?.focus();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  function select(action: () => void) {
    setOpen(false);
    trigger.current?.focus();
    action();
  }
  return <div ref={container} className={`archiveActions${onDownload ? ' downloadOptions' : ''}`} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} disabled={disabled} aria-label={onDownload ? `下载 ${title}` : `${title} 的更多操作`}
      aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {onDownload ? <><Icon name="tasks" />下载</> : <Icon name="more" />}
    </button>
    {open && <div className="cardMenu">
      {onDownload && <button onClick={() => select(onDownload)}>仅下载</button>}
      {onHuaweiUpload && <button onClick={() => select(onHuaweiUpload)}>{huaweiUploadLabel ?? (onDownload ? '下载并自动化上传' : '自动化上传')}</button>}
      {onOpenHuawei && <button onClick={() => select(onOpenHuawei)}>打开华为作品</button>}
      {onVerify && <button onClick={() => select(onVerify)}>校验归档</button>}
      <button onClick={()=>select(()=>void window.archiveApi.call('reportWork',title).catch(e=>alert(e.message)))}>记录日报</button>
      {onStash && <button onClick={()=>select(onStash)}>加入文件暂存</button>}
      {onRedownload && <button onClick={() => select(onRedownload)}>重新下载</button>}
    </div>}
  </div>;
}

function PackageMark({ platform }: { platform: Platform }) {
  return <div className="packageMark" aria-hidden="true"><i /><i /><i /><Icon name={platform === 'xiaomi' ? 'component' : 'archive'} /></div>;
}

export function ProgressTrack({ percent, label }: { percent: number | null; label: string }) {
  return <div className={`progressTrack ${percent === null ? 'indeterminate' : ''}`} role="progressbar" aria-label={label} aria-valuenow={percent ?? undefined}>
    <div style={percent === null ? undefined : { width: `${percent}%` }} />
  </div>;
}
