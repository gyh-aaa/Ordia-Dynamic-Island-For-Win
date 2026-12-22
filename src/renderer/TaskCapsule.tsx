import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Job, HuaweiUploadJob, Group } from '../shared/types';
import { workCoverPaths, workCoverUrl } from '../shared/covers';
import { Icon } from './icons';
import { AnimatedValue, type Transition } from './islandcn/spring';
import { jobProgress, platformName } from './task-status';
import { countsFor, taskKind, uploadStage, type Task, type TaskTab, type TaskTarget } from './tasks';
import { activity, speed, useDownloadRates, useOutcome } from './useTaskActivity';
import './task-capsule.css';

type Go = (target: TaskTarget) => void;
type Props = {
  jobs: Job[]; uploads: HuaweiUploadJob[]; serviceUrl: string; paused: boolean;
  onPause: () => void; onTasks: Go;
};

// IslandCN's fitted body and width springs, with geometry sized for this desktop title bar.
const expandBody: Transition = { kind: 'spring', spring: { response: 0.517, dampingFraction: 0.824 } };
const collapseBody: Transition = { kind: 'spring', spring: { response: 0.479, dampingFraction: 0.894 } };
const expandWidth: Transition = { kind: 'spring', spring: { response: 0.497, dampingFraction: 0.825 } };
const collapseWidth: Transition = { kind: 'spring', spring: { response: 0.453, dampingFraction: 0.928 } };

export function TaskCapsule({ jobs, uploads, serviceUrl, paused, onPause, onTasks }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [width] = useState(() => new AnimatedValue(172, 0.15));
  const [height] = useState(() => new AnimatedValue(38, 0.15));
  const panelId = useId();
  useEffect(() => {
    if (expanded) { setClosing(true); return; }
    const timer = window.setTimeout(() => setClosing(false), 140);
    return () => window.clearTimeout(timer);
  }, [expanded]);
  const down = activity(jobs), up = activity(uploads);
  const rates = useDownloadRates(down.running);
  const outcome = useOutcome(jobs, uploads);
  const attention = up.attention.length;
  const attentionId = up.attention.map(t => t.key + t.status).join('|');
  const [announced, setAnnounced] = useState('');
  useEffect(() => {
    if (!attentionId) { setAnnounced(''); return; }
    const timer = window.setTimeout(() => setAnnounced(attentionId), 3800);
    return () => window.clearTimeout(timer);
  }, [attentionId]);
  const queued = down.queued.length + up.queued.length;
  const active = down.running.length + up.running.length;
  const showAttention = attention > 0 && (!active || announced !== attentionId);
  const both = !!(down.running.length && up.running.length);
  const compact = !active && !attention && !outcome;
  const tone = showAttention ? 'attention' : outcome ? (outcome.failed ? 'failed' : 'done') : both ? 'both'
    : down.running.length ? 'downloads' : up.running.length ? 'uploads' : 'idle';
  const targetWidth = expanded ? 432 : showAttention ? 326 : outcome ? 302 : both ? (attention ? 462 : 424) : active ? (attention ? 346 : 300) : queued ? 212 : 182;
  const headerHeight = expanded ? 52 : compact ? 38 : 46;
  const success = jobs.length + uploads.length > 0 && jobs.every(t => t.status === 'done') && uploads.every(t => t.status === 'done');
  const idle = paused ? '队列已暂停' : attention ? `${attention} 项待处理` : queued ? `${queued} 项等待中` : success ? '全部任务已完成' : '任务空闲';
  const notice = showAttention ? (attention > 1 ? `${attention} 项上传待处理` : uploadStage(up.attention[0]))
    : outcome ? `${outcome.count > 1 ? outcome.count + ' 项' : outcome.title} ${outcome.tab === 'uploads' ? '上传' : '归档'}${outcome.failed ? '失败' : '完成'}` : '';
  const open: Go = target => {
    setExpanded(false);
    trigger.current?.focus();
    onTasks(target);
  };
  const goAttention = () => open(attention === 1 ? { tab: 'uploads', key: up.attention[0].key } : { tab: 'uploads', status: 'attention' });
  function showNotice() {
    if (showAttention) goAttention();
    else if (outcome) open(outcome.count === 1 ? { tab: outcome.tab, key: outcome.key }
      : { tab: outcome.tab, status: outcome.failed ? 'failed' : 'done' });
  }

  useLayoutEffect(() => {
    const element = shell.current!;
    const content = panel.current!;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const now = () => performance.now() / 1000;
    let frame = 0;
    const draw = () => {
      const time = now();
      const atRest = [width.isAtRest(time), height.isAtRest(time)].every(Boolean);
      element.style.width = `${width.valueAt(time)}px`;
      element.style.height = `${height.valueAt(time)}px`;
      if (!atRest) frame = requestAnimationFrame(draw);
    };
    const resize = () => {
      cancelAnimationFrame(frame);
      const targetHeight = headerHeight + (expanded ? content.offsetHeight : 0);
      const time = now();
      if (targetWidth !== width.target || media.matches) {
        width.set(targetWidth, time, media.matches ? { kind: 'instant' } : targetWidth > width.target ? expandWidth : collapseWidth);
      }
      if (targetHeight !== height.target || media.matches) {
        height.set(targetHeight, time, media.matches ? { kind: 'instant' } : expanded ? expandBody : collapseBody);
      }
      draw();
    };
    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(content);
    media.addEventListener('change', resize);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', resize);
      cancelAnimationFrame(frame);
    };
  }, [expanded, headerHeight, height, targetWidth, width]);

  useEffect(() => {
    if (!expanded) return;
    const dismiss = (event: PointerEvent) => {
      if (!shell.current?.contains(event.target as Node)) setExpanded(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (shell.current?.contains(document.activeElement)) trigger.current?.focus();
        setExpanded(false);
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', onKey);
    };
  }, [expanded]);

  const summary = notice || (active ? `${active} 项进行中` : idle);
  return <div ref={shell} className={`taskCapsule tone-${tone}${expanded ? ' expanded' : ''}`} style={{ top: (64 - headerHeight) / 2 }}>
    <span className="srOnly" role="status">{summary}</span>
    <div className="capsuleHeader" style={{ height: headerHeight }}>
      {expanded ? <button className="islandHeading" onClick={() => setExpanded(false)}>
        <Icon name="work" />任务中心 <small>{paused ? '队列已暂停' : active ? `${active} 项进行中` : idle}</small>
      </button> : notice ?
        <button className="islandNotice" key={tone} title={notice} onClick={showNotice}>
          <span className="islandMark"><Icon name={tone === 'done' ? 'check' : 'alert'} /></span>
          <strong>{notice}</strong>{showAttention && <small>去处理</small>}
        </button> : active ?
        <div className="islandLive">
          {!!down.running.length && <LiveDownload jobs={down.running} rates={rates} serviceUrl={serviceUrl} open={open} />}
          {!!up.running.length && <LiveUpload job={up.running[0]} serviceUrl={serviceUrl} open={open} />}
          {attention > 0 && <button className="attentionBadge" title={`${attention} 项上传待处理`} onClick={goAttention}>
            <Icon name="alert" />{attention}</button>}
        </div> :
        <button className="islandIdle" onClick={() => setExpanded(true)}>
          <Icon name={paused ? 'pause' : queued ? 'work' : 'check'} />{idle}
        </button>}
      <button ref={trigger} className="capsuleTrigger" aria-label={expanded ? '收起任务摘要' : '展开任务摘要'}
        aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(value => !value)}>
        <Icon name="chevron" />
      </button>
    </div>
    <div ref={panel} id={panelId} className="capsulePanel" inert={!expanded} aria-hidden={!expanded}>
      {(expanded || closing) && <>
        <div className="islandList">
          <IslandGroup tab="downloads" tasks={jobs} preview={down.preview} rates={rates} serviceUrl={serviceUrl} open={open} />
          <IslandGroup tab="uploads" tasks={uploads} preview={up.preview} rates={rates} serviceUrl={serviceUrl} open={open} />
        </div>
        <footer>
          <button onClick={onPause} title={paused ? '继续下载与排队任务' : '暂停当前下载和后续队列，已开始的上传继续执行'}><Icon name={paused ? 'play' : 'pause'} />{paused ? '继续队列' : '暂停队列'}</button>
          <button onClick={() => open({ tab: up.preview.length && !down.preview.length ? 'uploads' : 'downloads' })}>查看全部任务 <Icon name="arrow" /></button>
        </footer>
      </>}
    </div>
  </div>;
}

type LiveProps = { serviceUrl: string; open: Go };
function LiveDownload({ jobs, serviceUrl, rates, open }: LiveProps & { jobs: Job[]; rates: Map<string, number> }) {
  const job = jobs[0];
  const multiple = jobs.length > 1;
  const progress = jobProgress(job);
  const percent = multiple && jobs.every(t => jobProgress(t).percent !== null)
    ? Math.floor(100 * jobs.reduce((sum, t) => sum + t.received, 0) / jobs.reduce((sum, t) => sum + t.total, 0))
    : multiple ? null : progress.percent;
  const rate = speed(jobs.reduce((sum, t) => sum + (rates.get(t.key) ?? 0), 0));
  const stages = [...new Set(jobs.map(t => jobProgress(t).label))];
  const text = multiple ? rate || (stages.length === 1 ? stages[0] : stages.join(' · ')) : [progress.label, rate].filter(Boolean).join(' · ');
  return <button className="liveTask downloadLive" onClick={() => open(multiple ? { tab: 'downloads', status: 'running' } : { tab: 'downloads', key: job.key })}>
    <Medallion key={job.key} job={job} percent={percent} serviceUrl={serviceUrl} />
    <span className="islandCopy"><strong key={job.key}>{multiple ? `下载 ${jobs.length} 项` : job.group.title}</strong>
      <small key={progress.label}><Icon name="tasks" />{text}</small></span>
    {percent !== null && <b>{percent}%</b>}
  </button>;
}

function LiveUpload({ job, serviceUrl, open }: LiveProps & { job: HuaweiUploadJob }) {
  const stage = uploadStage(job);
  const step = stage.match(/ (\d+\/\d+)$/)?.[1];
  return <button className="liveTask uploadLive" title={job.stage} onClick={() => open({ tab: 'uploads', key: job.key })}>
    <Medallion key={job.key} job={job} percent={null} serviceUrl={serviceUrl} />
    <span className="islandCopy"><strong key={job.key}>{job.group.title}</strong>
      <small key={stage}><Icon name={stageIcon(stage)} />{step ? stage.slice(0, -step.length) : stage}</small></span>
    {step && <b>{step}</b>}
  </button>;
}

function stageIcon(stage: string) {
  if (stage.includes('登录')) return 'person';
  if (stage.includes('云端')) return 'cloud';
  if (stage.includes('XML')) return 'code';
  if (stage.includes('核')) return 'shield';
  if (stage.includes('归档')) return 'archive';
  if (stage.includes('卡片')) return 'component';
  return 'upload';
}

function IslandGroup({ tab, tasks, preview, serviceUrl, rates, open }: LiveProps & {
  tab: TaskTab; tasks: Task[]; preview: Task[]; rates: Map<string, number>;
}) {
  const counts = countsFor(tasks);
  const downloads = tab === 'downloads';
  const label = downloads ? '下载任务' : '华为自动化上传';
  return <section className={downloads ? 'downloadLive' : 'uploadLive'} aria-label={label}>
    <div className="islandGroupTitle">
      <button onClick={() => open({ tab })}><Icon name={downloads ? 'tasks' : 'upload'} />{label}</button>
      {counts.running > 0 && <button onClick={() => open({ tab, status: 'running' })}>进行中 {counts.running}</button>}
      {counts.paused > 0 && <button onClick={() => open({ tab, status: 'paused' })}>已暂停 {counts.paused}</button>}
      {counts.queued > 0 && <button onClick={() => open({ tab, status: 'queued' })}>等待 {counts.queued}</button>}
      {counts.attention > 0 && <button className="attentionCount" onClick={() => open({ tab, status: 'attention' })}>待处理 {counts.attention}</button>}
      {counts.failed > 0 && <button className="failureCount" onClick={() => open({ tab, status: 'failed' })}>失败 {counts.failed}</button>}
    </div>
    {preview.length ? preview.map(task => {
      const downloading = 'received' in task;
      const progress = downloading ? jobProgress(task) : null;
      const stage = downloading ? jobProgress(task).label : uploadStage(task);
      const step = !downloading && stage.match(/ (\d+)\/(\d+)$/);
      const rate = downloading && task.status === 'running' ? speed(rates.get(task.key)) : '';
      const percent = progress?.percent ?? null;
      return <button key={task.key} className={`islandRow kind-${taskKind(task)}`} onClick={() => open({ tab, key: task.key })}>
        <Thumb group={task.group} serviceUrl={serviceUrl} />
        <span className="islandCopy">
          <strong>{task.group.title}</strong>
          <small>{[platformName[task.group.platform], stage, rate].filter(Boolean).join(' · ')}</small>
          {step && Number(step[2]) <= 20 ? <span className="islandSteps" aria-hidden="true">
            {Array.from({ length: Number(step[2]) }, (_, i) => <i key={i} className={i < Number(step[1]) ? 'lit' : ''} />)}
          </span> : task.status === 'running' && <span className="islandTrack">
            <span style={percent === null ? undefined : { width: percent + '%' }} className={percent === null ? 'moving' : ''} />
          </span>}
        </span>
        {percent !== null ? <b>{percent}%</b> : taskKind(task) === 'attention' ? <b>去处理</b>
          : <Icon name={downloading ? 'arrow' : stageIcon(stage)} />}
      </button>;
    }) : <p>{counts.done ? `已完成 ${counts.done} 项` : '暂无进行中的任务'}</p>}
  </section>;
}

function Medallion({ job, percent, serviceUrl }: { job: Task; percent: number | null; serviceUrl: string }) {
  const id = useId();
  return <span className="islandMedallion">
    <Thumb group={job.group} serviceUrl={serviceUrl} />
    <svg viewBox="0 0 40 40" className={percent === null ? 'rotating' : ''} aria-hidden="true">
      <defs><linearGradient id={id} x2="100%" y2="100%">
        <stop stopColor="currentColor" /><stop offset="1" stopColor="#f3fcff" />
      </linearGradient></defs>
      <circle cx="20" cy="20" r="18" stroke="#d6edff30" />
      <circle cx="20" cy="20" r="18" pathLength="100" stroke={`url(#${id})`} strokeLinecap="round"
        strokeDasharray="100" strokeDashoffset={100 - (percent ?? 62)} />
    </svg>
  </span>;
}

function Thumb({ group, serviceUrl }: { group: Group; serviceUrl: string }) {
  const paths = workCoverPaths(group);
  const [index, setIndex] = useState(0);
  const path = paths[index];
  return <span className="islandThumb">{path ?
    <img key={path} src={workCoverUrl(path, serviceUrl)} alt="" onError={() => setIndex(i => i + 1)} /> :
    <Icon name={group.platform === 'huawei' ? 'component' : 'archive'} />}</span>;
}
