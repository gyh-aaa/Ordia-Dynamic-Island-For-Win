import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import type { ArchiveRecord, FolderResult, Group, HuaweiImportMethod, HuaweiUploadJob, Job, Listing, Platform, Snapshot } from '../shared/types';
import { canRestartHuaweiUpload, groupKey, radiusLabels, workKey } from '../shared/types';
import { ConfirmDialog, type Confirmation } from './ConfirmDialog';
import { PreviewProvider } from './CoverPreview';
import { Icon } from './icons';
import { SettingsPage } from './SettingsPage';
import { TaskCapsule } from './TaskCapsule';
import { jobProgress, platformName } from './task-status';
import { initialFilter, selectTasks, filterNames, taskLabel, taskTime, visibleHistory, type Filter, type TaskFilter, type TaskTab, type TaskTarget } from './tasks';
import { ProgressTrack, WorkCard, WorkPagination, WorkVisual } from './Workbench';
import './style.css';

type State = Snapshot & { listing: Listing | null; listError: string };
declare global { interface Window { archiveApi: { locate:(fn:(t:(TaskTarget&{retry:boolean;login:boolean})|{tab:'work';taskId:string;platform:Platform;title:string})=>void)=>()=>void; call: (method: string, arg?: unknown) => Promise<any>; onState: (cb: (s: State) => void) => () => void } } }
export type Action = (method: string, arg?: unknown, success?: string) => Promise<any>;

const navigation = [
  { id: 'work', label: '工作台作品' },
  { id: 'tasks', label: '下载与上传任务' },
  { id: 'search', label: '本地查找' },
  { id: 'settings', label: '设置' },
] as const;
const taskTabs = [
  { id: 'downloads', label: '下载任务', icon: 'tasks' },
  { id: 'uploads', label: '华为自动化上传', icon: 'upload' },
] as const;

type UploadDraft = { url?: string; review?: boolean; chosenFile?: string };
const noGroups: Group[] = [];
const noJobs: Job[] = [];
const fmtBytes = (n: number) => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;

function useGridPage<T>(items: T[], active: boolean, viewport: RefObject<HTMLElement | null>, type: 'work' | 'task') {
  const gridRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(8);
  const enabled = active && items.length > 0;
  useLayoutEffect(() => {
    const grid = gridRef.current, container = viewport.current;
    if (!enabled || !grid || !container) return;
    const measure = () => {
      const style = getComputedStyle(grid);
      const columns = Number(style.getPropertyValue(`--${type}-columns`));
      const rows = Number(style.getPropertyValue(`--${type}-rows`));
      if (columns > 0 && rows > 0) setSize(columns * rows);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    observer.observe(container);
    return () => observer.disconnect();
  }, [enabled, viewport, type]);
  useEffect(() => {
    setOffset(current => Math.min(current, Math.max(0, items.length - 1)));
  }, [items.length]);

  // Keep the first item of the selected page in view when the grid changes size.
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(pageCount, Math.floor(offset / size) + 1);
  const first = (page - 1) * size;
  const visible = items.slice(first, first + size);
  function onPage(next: number) {
    setOffset((next - 1) * size);
    if (viewport.current) viewport.current.scrollTop = 0;
  }
  return { gridRef, visible, pagination: { page, pageCount, size, start: first + 1, end: first + visible.length, total: items.length, onPage } };
}

function App() {
  const [state, setState] = useState<State | null>(null);
  const [page, setPage] = useState<(typeof navigation)[number]['id']>('work');
  const [taskTab, setTaskTab] = useState<TaskTab>('downloads');
  const [filters, setFilters] = useState<Record<TaskTab, TaskFilter>>({ downloads: initialFilter, uploads: initialFilter });
  const [jump, setJump] = useState<TaskTarget | null>(null);
  useEffect(() => {
    if (!jump) return;
    const timer = window.setTimeout(() => setJump(null), 2500);
    return () => window.clearTimeout(timer);
  }, [jump]);
  const [uploadDrafts, setUploadDrafts] = useState<Record<string, UploadDraft>>({});
  const [query, setQuery] = useState('');
  const [reviewTarget, setReviewTarget] = useState('');
  const [producer, setProducer] = useState('');
  const [platform, setPlatform] = useState('');
  const [status, setStatus] = useState<'pending' | 'all'>('pending');
  const mainRef = useRef<HTMLElement>(null);
  const [folderQuery, setFolderQuery] = useState('');
  const [folderResults, setFolderResults] = useState<FolderResult[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  useEffect(() => {
    const unsub = window.archiveApi.onState(setState);
    window.archiveApi.call('snapshot').then(setState).catch(e => setNotice({ kind: 'error', text: e.message }));
    return unsub;
  }, []);
  useEffect(()=>{setReviewTarget('');},[state?.settings.serviceUrl]);
  const listError = state?.listError;
  useEffect(() => {
    if (listError) setNotice({ kind: 'error', text: listError });
  }, [listError]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice(current => current === notice ? null : current);
    }, notice.kind === 'ok' ? 3500 : 6500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (page !== 'search') return;
    let current = true;
    const timer = setTimeout(() => {
      window.archiveApi.call('search', folderQuery).then(result => {
        if (current) setFolderResults(result);
      }).catch(() => {});
    }, 80);
    return () => { current = false; clearTimeout(timer); };
  }, [page, folderQuery, state?.folders]);

  const action: Action = async (method, arg, success) => {
    try {
      const result = await window.archiveApi.call(method, arg);
      if (result?.listError) setNotice({ kind: 'error', text: result.listError });
      else if (success) setNotice({ kind: 'ok', text: success });
      return result;
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || String(e) });
      return null;
    }
  };

  const groups = state?.listing?.groups ?? noGroups;
  const producers = useMemo(() => Array.from(new Set(groups.map(g => g.producer || g.owner || '').filter(Boolean))), [groups]);
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return groups.filter(g => {
      if (reviewTarget) return workKey(g) === reviewTarget;
      if (status === 'pending' && g.pendingCount <= 0) return false;
      if (producer && (g.producer || g.owner) !== producer) return false;
      if (platform && g.platform !== platform) return false;
      if (!term) return true;
      const text = [g.title, g.producer, g.owner, ...g.components.map((c: any) => c?.name || c?.title || '')].join(' ').toLocaleLowerCase();
      return text.includes(term);
    });
  }, [groups, status, producer, platform, query, reviewTarget]);
  const hasWorks = filtered.length > 0;
  const workGrid = useGridPage(filtered, page === 'work', mainRef, 'work');
  const selectWorkPage = workGrid.pagination.onPage;

  const jobs = state?.jobs ?? noJobs;
  const uploads = state?.uploads ?? [];
  const downloads = visibleHistory(jobs);
  const uploadHistory = visibleHistory(uploads);
  const downloadView = selectTasks(downloads, filters.downloads);
  const uploadView = selectTasks(uploadHistory, filters.uploads);
  const currentView = taskTab === 'downloads' ? downloadView : uploadView;
  const filter = filters[taskTab];
  const completed = currentView.items.filter(t => t.status === 'done');
  const jobsByKey = new Map(jobs.map(j => [j.key, j]));
  const uploadsByKey = new Map(uploads.map(j => [j.key, j]));
  const archives = new Map((state?.archives ?? []).map(a => [a.key, a]));
  const latestArchiveByWork = new Map((state?.archives ?? []).map(a => [workKey(a), a]));
  const paused = state?.queuePaused ?? false;
  const pendingCount = groups.filter(g => g.pendingCount > 0).length;
  function showTasks(tab: TaskTab = 'downloads') {
    setTaskTab(tab);
    setPage('tasks');
  }

  function changeFilter(change: Partial<TaskFilter>) {
    setJump(null);
    setFilters(prev => ({ ...prev, [taskTab]: { ...prev[taskTab], ...change } }));
  }
  function locateTask(target: TaskTarget) {
    setFilters(prev => ({ ...prev, [target.tab]: { query: '', status: target.status ?? 'all' } }));
    setJump(target);
    showTasks(target.tab);
  }
  useEffect(()=>window.archiveApi.locate(target=>{
    if(target.tab==='work'){
      setReviewTarget(workKey(target));setStatus('all');setQuery(target.title);
      setPlatform(target.platform);setProducer('');selectWorkPage(1);setPage('work');
      mainRef.current?.scrollTo(0,0);return;
    }
    locateTask(target);
    if(target.login)void action('retryHuaweiUpload',target.key);
    if(target.retry)void action('retry',target.key);
  }),[]);
  function clearCompleted() {
    const entries = completed.map(({ key, updatedAt }) => ({ key, updatedAt }));
    setConfirmation({
      title: '清理已完成记录',
      detail: `从当前筛选结果中移除 ${entries.length} 条已完成的${taskTab === 'downloads' ? '下载' : '上传'}记录（含其他分页）。本地文件和华为作品关联会保留。`,
      confirmLabel: '清理记录',
      onConfirm: async () => {
        const count = await action('clearCompleted', { tab: taskTab, entries });
        if (typeof count === 'number') setNotice({ kind: 'ok', text: `已清理 ${count} 条完成记录` });
      },
    });
  }

  async function refreshList() {
    setRefreshing(true);
    await action('refresh', undefined, '列表已刷新');
    setRefreshing(false);
  }

  function syncAll() {
    if (!pendingCount || syncing) return;
    setConfirmation({
      title: '同步待测作品',
      detail: `将 ${pendingCount} 个待测平台项加入下载队列，跳过已完成且校验通过的版本。`,
      confirmLabel: '加入队列',
      onConfirm: async () => {
        setSyncing(true);
        const count = await action('enqueuePending');
        setSyncing(false);
        if (typeof count === 'number') {
          setNotice({ kind: 'ok', text: `已加入 ${count} 项下载任务` });
          locateTask({ tab: 'downloads' });
        }
      },
    });
  }

  function redownload(group: Group) {
    setConfirmation({
      title: '重新下载作品',
      detail: `将下载「${group.title}」的最新 ${platformName[group.platform]} 平台包，校验通过后整包替换本地归档。`,
      confirmLabel: '重新下载',
      onConfirm: async () => {
        const count = await action('redownload', group, '已加入重新下载队列');
        if (typeof count === 'number') locateTask({ tab: 'downloads', key: groupKey(group) });
      },
    });
  }

  function uploadHuawei(group: Group) {
    if (uploadsByKey.has(groupKey(group))) {
      setNotice({ kind: 'ok', text: '此版本已有华为上传任务' });
      locateTask({ tab: 'uploads', key: groupKey(group) });
      return;
    }
    setConfirmation({
      title: '华为自动化上传',
      detail: `将「${group.title}」加入上传队列，自动完成归档和校验。`,
      importPreference: state?.settings.huaweiImportPreference ?? 'ask',
      confirmLabel: '开始上传',
      onConfirm: async radiusMode => {
        const added = await action('enqueueHuaweiUpload', { group, radiusMode });
        if (typeof added !== 'boolean') return;
        setNotice({ kind: 'ok', text: added ? '已加入华为自动化上传队列' : '此版本已有华为上传任务' });
        locateTask({ tab: 'uploads', key: groupKey(group) });
      },
    });
  }

  function restartHuawei(job: HuaweiUploadJob) {
    setConfirmation({
      title: '重新上传华为作品',
      detail: `将在 Theme Studio 重新导入「${job.group.title}」并替换本地关联，原云端作品会保留。`,
      importPreference: state?.settings.huaweiImportPreference ?? 'ask',
      confirmLabel: '重新上传',
      onConfirm: async radiusMode => {
        if (await action('restartHuaweiUpload', { key: job.key, radiusMode }, '已加入重新上传队列') !== null)
          locateTask({ tab: 'uploads', key: job.key });
      },
    });
  }

  function removeArchive(archive: ArchiveRecord, title: string) {
    setConfirmation({
      title: '删除本地归档',
      detail: `将「${title}」的${platformName[archive.platform]}归档移到回收站。\n${archive.path}`,
      confirmLabel: '移到回收站',
      onConfirm: async () => {
        const moved = await action('deleteArchive', archive.key);
        if (typeof moved === 'boolean') {
          setNotice({ kind: 'ok', text: moved ? '本地归档已移到回收站' : '已移除失效的归档记录' });
        }
      },
    });
  }

  return <div className="app">
    <header className="titlebar">
      <div className="brand"><span><Icon name="archive" /></span>组件测试归档</div>
      {state && <TaskCapsule jobs={downloads} uploads={uploadHistory} serviceUrl={state.settings.serviceUrl}
        paused={paused} onPause={() => action('pauseQueue', !paused)} onTasks={locateTask} />}
    </header>
    <aside className="sidebar">
      <nav aria-label="主导航"><button className="navItem" aria-label="桌面助手" title="桌面助手" onClick={()=>action('desktop','shelf')}><Icon name="archive"/></button>{navigation.map(item => <button key={item.id} className="navItem"
        aria-label={item.label} title={item.label} aria-current={page === item.id ? 'page' : undefined}
        onClick={() => item.id === 'tasks' ? showTasks() : setPage(item.id)}>
        <Icon name={item.id} />
      </button>)}</nav>
      <span className={`connectionDot ${state?.listError ? 'offline' : state?.listing ? 'online' : ''}`}
        role="img" aria-label={state?.listError ? '工作台离线' : state?.listing ? '工作台已连接' : '正在连接工作台'}
        title={state?.listError ? '工作台离线 · 本地可用' : state?.listing ? '工作台已连接' : '正在连接工作台'} />
    </aside>
    <main className={`main page-${page}`} key={page} ref={mainRef}>
      {!state ? <div className="loading">正在读取本地记录…</div> : <>
        {!state.settings.archiveRoot && page !== 'settings' && <div className="setupBanner">
          <div><strong>请选择归档根目录</strong><p>下载完成的作品会保存在这里。</p></div>
          <button className="primary" onClick={() => action('chooseArchiveRoot')}><Icon name="folder" />选择文件夹</button>
        </div>}
        {page === 'work' && <section className="workbench" aria-labelledby="work-title">
          <header className="pageHeader">
            <h1 id="work-title">{reviewTarget?'反馈复测':'工作台作品'}</h1>
            {reviewTarget&&<button className="glassButton" onClick={()=>{setReviewTarget('');setQuery('');setPlatform('');selectWorkPage(1);}}>返回全部作品</button>}
            <div className="headerActions">
              <button className="primary" onClick={syncAll} disabled={!pendingCount || !state.settings.archiveRoot || syncing}>
                <Icon name="tasks" />同步待测
              </button>
              <button className="glassButton iconButton" aria-label="刷新列表" title="刷新列表" onClick={refreshList} disabled={refreshing}>
                <Icon name="refresh" className={refreshing ? 'spinning' : undefined} />
              </button>
            </div>
          </header>
          <div className="toolbar" role="search">
            <label className="searchField"><Icon name="search" />
              <input aria-label="搜索作品或组件" value={query} onChange={e => { setReviewTarget(''); setQuery(e.target.value); selectWorkPage(1); }} placeholder="搜索作品或组件" />
            </label>
            <label className="filterSelect">
              <select aria-label="制作人" value={producer} onChange={e => { setReviewTarget(''); setProducer(e.target.value); selectWorkPage(1); }}>
                <option value="">制作人</option>{producers.map(p => <option key={p}>{p}</option>)}
              </select><Icon name="chevron" />
            </label>
            <label className="filterSelect">
              <select aria-label="平台" value={platform} onChange={e => { setReviewTarget(''); setPlatform(e.target.value); selectWorkPage(1); }}>
                <option value="">平台</option>{Object.entries(platformName).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select><Icon name="chevron" />
            </label>
            <div className="segmented" aria-label="作品状态">
              <button aria-pressed={status === 'pending'} onClick={() => { setReviewTarget(''); setStatus('pending'); selectWorkPage(1); }}>待测</button>
              <button aria-pressed={status === 'all'} onClick={() => { setReviewTarget(''); setStatus('all'); selectWorkPage(1); }}>全部</button>
            </div>
          </div>
          {hasWorks ? <>
            <WorkPagination {...workGrid.pagination} />
            <div className="worksGrid" ref={workGrid.gridRef}>
              {workGrid.visible.map(group => {
                const key = groupKey(group);
                const archive = archives.get(key);
                const upload = uploadsByKey.get(key);
                const restart = upload && canRestartHuaweiUpload(upload) ? upload : undefined;
                const latestArchive = latestArchiveByWork.get(workKey(group));
                const deleteTarget = archive ?? latestArchive;
                return <WorkCard key={key} group={group} serviceUrl={state.settings.serviceUrl}
                  listingRevision={state.listing?.generatedAt} archive={archive} hasPreviousArchive={!!latestArchive} job={jobsByKey.get(key)}
                  downloadDisabled={!state.settings.archiveRoot}
                  onDownload={() => action('enqueue', group, '已加入下载队列')}
                  onHuaweiUpload={group.platform === 'huawei' ? () => restart ? restartHuawei(restart) : void uploadHuawei(group) : undefined}
                  huaweiUploadLabel={restart ? (archive ? '重新上传' : '下载并重新上传') : undefined}
                  onOpenHuawei={upload?.status === 'done' && upload.projectId ? () => action('openHuaweiProject', upload.key) : undefined}
                  onOpen={() => archive && action('openFolder', archive.path)}
                  onDelete={deleteTarget ? () => removeArchive(deleteTarget, group.title) : undefined}
                  onVerify={() => archive && action('revalidate', archive.key, '归档文件校验通过')}
                  onRedownload={() => redownload(group)} />;
              })}
            </div>
          </> : <Empty icon="work"
            title={state.listError ? '工作台暂不可用' : !state.listing ? '正在连接工作台' : groups.length ? '没有符合条件的作品' : '工作台暂无作品'}
            detail={state.listError ? '可打开本地查找，或在设置中检查工作台连接。' : groups.length ? '试试调整筛选条件。' : undefined} />}
        </section>}
        {page === 'tasks' && <section className="subpage taskPage" aria-labelledby="tasks-title">
          <header className="pageHeader">
            <div><h1 id="tasks-title">下载与上传任务</h1>
              <p>{paused ? '下载已暂停 · 正在写入的归档和已开始的上传会完成' : '最多同时下载 2 项 · 华为上传逐项执行'}</p></div>
            <div className="headerActions taskControls">
            <label className="searchField"><Icon name="search" />
              <input type="search" aria-label="搜索任务" placeholder="作品、制作人或任务 ID" value={filter.query}
                onChange={event => changeFilter({ query: event.target.value })} />
            </label>
            <button className="glassButton" onClick={clearCompleted} disabled={!completed.length}
              title="清理筛选结果中的已完成记录，保留文件和作品关联">清理已完成</button>
            <button className="primary" title={paused ? '继续下载和上传队列' : '暂停当前下载和后续队列，已开始的上传继续执行'}
              onClick={() => action('pauseQueue', !paused)}><Icon name={paused ? 'play' : 'pause'} />{paused ? '继续队列' : '暂停队列'}</button></div>
          </header>
          <div className="taskToolbar">
            <div className="taskTabs" role="tablist" aria-label="任务类型">
              {taskTabs.map(({ id, label, icon }) => <button key={id} id={`tab-${id}`} role="tab"
                aria-selected={taskTab === id} aria-controls={`panel-${id}`} tabIndex={taskTab === id ? 0 : -1}
                onClick={() => setTaskTab(id)} onKeyDown={event => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                  event.preventDefault();
                  const next = event.key === 'Home' ? 'downloads' : event.key === 'End' ? 'uploads'
                    : id === 'downloads' ? 'uploads' : 'downloads';
                  setTaskTab(next);
                  document.getElementById(`tab-${next}`)?.focus();
                }}>
                <Icon name={icon} />{label}<span>{id === 'downloads' ? downloads.length : uploadHistory.length}</span>
              </button>)}
            </div>
            <TaskStats counts={currentView.counts} active={filter.status} onSelect={status => changeFilter({ status })} />
          </div>
          <TaskPanel id="downloads" active={taskTab} tasks={downloadView.items} filter={filters.downloads} jump={jump} label="下载任务" serviceUrl={state.settings.serviceUrl}
            empty={<Empty icon="tasks" title="还没有下载任务" detail="在工作台选择要下载的作品。" />}>
            {job => {
              const archive = archives.get(job.key);
              return <DownloadTask job={job} action={action} archive={archive}
                onDelete={archive ? () => removeArchive(archive, job.group.title) : undefined} />;
            }}
          </TaskPanel>
          <TaskPanel id="uploads" active={taskTab} tasks={uploadView.items} filter={filters.uploads} jump={jump} label="上传任务" serviceUrl={state.settings.serviceUrl}
            empty={<Empty icon="upload" title="还没有上传任务" detail="在工作台选择华为作品，点击“自动化上传”或“下载并自动化上传”。" />}>
            {job => <HuaweiUploadTask job={job} action={action} onRestart={() => restartHuawei(job)}
              draft={uploadDrafts[job.key]} updateDraft={change => setUploadDrafts(prev => ({
                ...prev, [job.key]: { ...prev[job.key], ...change },
              }))} />}
          </TaskPanel>
        </section>}
        {page === 'search' && <section className="subpage">
          <header className="pageHeader">
            <h1>本地查找</h1>
            <button className="primary" onClick={() => action('reindex', undefined, '索引已重建')}><Icon name="refresh" />重建索引</button>
          </header>
          <label className="searchField heroSearch"><Icon name="search" />
            <input autoFocus aria-label="搜索本地文件夹" value={folderQuery} onChange={e => setFolderQuery(e.target.value)} placeholder="输入作品、制作人、平台或文件夹名" />
          </label>
          <div className="searchMeta">{state.indexState} · {folderResults.length === 250 ? '显示前 250 项，可继续输入缩小范围' : `显示 ${folderResults.length} 项`}</div>
          {folderResults.length ? <div className="resultList">{folderResults.map(folder => {
            const platformLabel = platformName[folder.platform as Platform] || folder.platform;
            const details = [folder.producer, folder.title, platformLabel, folder.version?.slice(0, 9)].filter(Boolean);
            return <button className="result" key={folder.path} onClick={async () => {
              if (await action('openFolder', folder.path) === null) window.archiveApi.call('reindex').catch(() => {});
            }}>
              <span className="resultIcon"><Icon name="folder" /></span>
              <span className="resultInfo"><strong>{folder.name}</strong><small title={`${folder.path}\n所属根目录 ${folder.root}`}>{folder.path}</small>
                {details.length > 0 && <small>{details.join(' / ')}</small>}
              </span>
              <Icon name="external" />
            </button>;
          })}</div> : <Empty icon="folder" title={folderQuery ? '没有找到匹配的文件夹' : '还没有可搜索的文件夹'}
            detail={folderQuery ? '换个关键词，或检查搜索目录是否已加入索引。' : '选择归档根目录，或在设置中添加其他搜索目录。'} />}
        </section>}
        {page === 'settings' && <SettingsPage settings={state.settings} listError={state.listError} action={action} confirm={setConfirmation} />}
      </>}
    </main>
    {notice && <div className={`toast ${notice.kind}`}>
      <div className="toastMessage" role={notice.kind === 'error' ? 'alert' : 'status'}>
        <span className="toastGlyph"><Icon name={notice.kind === 'ok' ? 'check' : 'alert'} /></span>
        <span>{notice.text}</span>
      </div>
      <button className="iconButton" aria-label="关闭通知" onClick={() => setNotice(null)}><Icon name="close" /></button>
    </div>}
    {confirmation && <ConfirmDialog request={confirmation} onDismiss={() => setConfirmation(null)} />}
  </div>;
}

function TaskStats({ counts, active, onSelect }: {
  counts: Record<Filter, number>; active: Filter; onSelect: (filter: Filter) => void;
}) {
  return <div className="taskStats" role="group" aria-label="按状态筛选任务">
    {(Object.keys(filterNames) as Filter[]).map(kind => {
      if (kind !== active && !counts[kind] && ['attention', 'cancelled', 'paused'].includes(kind)) return null;
      return <button key={kind} type="button" className={`stat-${kind}`} aria-pressed={active === kind}
        onClick={() => onSelect(kind === active ? 'all' : kind)}>{filterNames[kind]}<strong>{counts[kind]}</strong></button>;
    })}
  </div>;
}

function Empty({ icon, title, detail }: { icon: 'work' | 'tasks' | 'upload' | 'folder' | 'search'; title: string; detail?: string }) {
  return <div className="empty"><span><Icon name={icon} /></span><strong>{title}</strong>{detail && <p>{detail}</p>}</div>;
}

function TaskPanel<T extends Job | HuaweiUploadJob>({ id, active, tasks, filter, jump, label, serviceUrl, children, empty }: {
  id: TaskTab; active: TaskTab; tasks: T[]; filter: TaskFilter; jump: TaskTarget | null; label: string; serviceUrl: string;
  children: (job: T) => ReactNode; empty: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const selected = id === active;
  const { gridRef, visible, pagination } = useGridPage(tasks, selected, viewport, 'task');
  const [highlight, setHighlight] = useState<string>();
  const target = jump?.tab === id ? jump : null;
  const card = useRef<HTMLElement>(null);
  const previousFilter = useRef(filter);
  useLayoutEffect(() => {
    if (previousFilter.current !== filter) pagination.onPage(1);
    previousFilter.current = filter;
    if (!target?.key) { setHighlight(undefined); return; }
    setHighlight(target.key);
  }, [filter, target]);
  const index = highlight ? tasks.findIndex(t => t.key === highlight) : -1;
  const perPage = pagination.size;
  useLayoutEffect(() => {
    if (index < 0 || !selected) return;
    const page = Math.floor(index / perPage) + 1;
    if (page !== pagination.page) pagination.onPage(page);
    else card.current?.scrollIntoView({ block: 'nearest' });
  }, [index, perPage, selected, pagination.page, highlight, target]);
  return <div className="taskPanel" id={`panel-${id}`} role="tabpanel" aria-labelledby={`tab-${id}`} hidden={!selected}>
    {tasks.length ? <>
      <WorkPagination label={label} {...pagination} onPage={page => { setHighlight(undefined); pagination.onPage(page); }} />
      <div className="taskViewport" ref={viewport} tabIndex={0} aria-label={label}>
        <div className="taskGrid" ref={gridRef}>{visible.map(job =>
          <article key={job.key} ref={highlight === job.key ? card : undefined}
            className={`workCard taskCard${job.status === 'running' ? ' workActive' : ''}${highlight === job.key ? ' located' : ''}`}>
            <WorkVisual group={job.group} serviceUrl={serviceUrl}>
              <span className={`state overlayStatus state-${job.status}`}>
                {taskLabel(job)}
              </span>
            </WorkVisual>
            <div className="workBody">
              <div className="taskTitle"><h2 title={job.group.title}>{job.group.title}</h2>
                <TaskTimestamp job={job} /></div>
              {children(job)}
            </div>
          </article>
        )}</div>
      </div>
    </> : filter.query || filter.status !== 'all'
      ? <Empty icon="search" title="没有符合条件的任务" detail="试试其他关键词，或切换到全部状态。" /> : empty}
  </div>;
}

function TaskTimestamp({ job }: { job: Job | HuaweiUploadJob }) {
  const time = taskTime(job);
  return time && <span className="taskTime" tabIndex={0} title={time.detail} aria-label={time.detail}>{time.label}</span>;
}

function DownloadTask({ job, action, archive, onDelete }: { job: Job; action: Action; archive?: ArchiveRecord; onDelete?: () => void }) {
  const progress = jobProgress(job);
  const producer = job.group.producer || job.group.owner;
  return <>
    <div className="taskInfo">
      <p title={job.group.versionKey}>{[producer, job.group.versionKey.slice(0, 9)].filter(Boolean).join(' · ')}</p>
      <div className="taskStage"><span>{job.stage}</span>
        {progress.percent !== null && <span>{fmtBytes(job.received)} / {fmtBytes(job.total)} · {progress.percent}%</span>}
      </div>
      {(job.status === 'running' || (job.status === 'paused' && progress.percent !== null)) && <ProgressTrack percent={progress.percent} label={progress.label} />}
      {job.error && <div className="taskError">{job.error}</div>}
    </div>
    <div className="taskActions">
      {job.status === 'done' && archive && <button className="secondary" onClick={() => action('openFolder', archive.path)}><Icon name="folder" />打开文件夹</button>}
      {job.status === 'done' && archive && <button className="secondary" onClick={()=>action('stashArchive',archive.path,'已加入暂存')}>暂存</button>}
      {job.status === 'done' && onDelete && <button className="secondary archiveDelete" onClick={onDelete}>删除归档</button>}
      {job.status === 'queued' && <button className="secondary" onClick={() => action('cancelQueued', job.key)}>取消任务</button>}
      {(job.status === 'failed' || job.status === 'cancelled') && <button className="secondary" onClick={() => action('retry', job.key)}>重试</button>}
    </div>
  </>;
}

function HuaweiUploadTask({ job, action, onRestart, draft = {}, updateDraft }: {
  job: HuaweiUploadJob; action: Action; onRestart: () => void; draft?: UploadDraft; updateDraft: (change: UploadDraft) => void;
}) {
  const { review, url = '', chosenFile = '' } = draft;
  const [busy, setBusy] = useState(false);
  const hwtFiles = job.hwtFiles ?? [];
  const hwtFile = hwtFiles.includes(chosenFile) ? chosenFile : hwtFiles[0];
  const directImport = job.importMethod === 'hwt';
  async function chooseMethod(method: HuaweiImportMethod) {
    setBusy(true);
    await action('selectHuaweiImportMethod', { key: job.key, method, hwtFile });
    setBusy(false);
  }
  async function resolveCreate(confirmedMissing: boolean) {
    setBusy(true);
    const result = await action('resolveHuaweiCreate', { key: job.key, url: url.trim(), confirmedMissing });
    if (result !== null) updateDraft({ review: false, url: '' });
    setBusy(false);
  }
  return <>
    <div className="taskInfo">
      <p title={job.group.versionKey}>{job.group.versionKey.slice(0, 9)}{job.importMethod && ` · ${directImport ? '直接导入 HWT' : '新建卡片'}`}
        {!directImport && job.radiusMode && ` · 圆角${radiusLabels[job.radiusMode]}`}</p>
      {job.title && job.title !== job.group.title && <p>华为作品名 {job.title}</p>}
      <div className="taskStage"><span>{job.stage}</span></div>
      {job.status === 'running' && <ProgressTrack percent={null} label={job.stage} />}
      {job.error && <div className="taskError">{job.error}</div>}
      {job.status === 'waiting-method' && <div className="uploadReview">
        {hwtFiles.length > 1 ? <div className="settingInputRow">
          <select aria-label="要导入的 HWT 文件" value={hwtFile} disabled={busy} onChange={event => updateDraft({ chosenFile: event.target.value })}>
            {hwtFiles.map(file => <option key={file} value={file}>{file}</option>)}
          </select>
        </div> : hwtFile && <p title={hwtFile}>{hwtFile}</p>}
        <div className="uploadReviewActions">
          <button className="primary" disabled={busy || !hwtFile} onClick={() => void chooseMethod('hwt')}>直接导入 HWT</button>
          <button className="secondary" disabled={busy} onClick={() => void chooseMethod('cards')}>新建卡片并导入素材和 XML</button>
        </div>
      </div>}
      {review && job.status === 'needs-review' && <form className="uploadReview" onSubmit={event => {
        event.preventDefault();
        if (url.trim()) void resolveCreate(false);
      }}>
        <p>{directImport ? '请在华为作品列表核对 HWT 是否已导入。' : `请在华为作品列表核对「${job.title || job.group.title}」。`}如果有对应作品，复制它的编辑器链接。</p>
        <label className="searchField">
          <input type="url" aria-label="华为作品编辑器链接" placeholder="粘贴华为作品链接" value={url} onChange={event => updateDraft({ url: event.target.value })} />
        </label>
        <div className="uploadReviewActions">
          <button className="secondary" type="submit" disabled={busy || !url.trim()}>关联已有作品</button>
          <button className="secondary" type="button" disabled={busy} onClick={() => void resolveCreate(true)}>
            {directImport ? '确认未导入并重试' : '确认未创建并重试'}
          </button>
        </div>
      </form>}
    </div>
    <div className="taskActions">
      {job.status === 'queued' && <button className="secondary" title="保留归档和已开始的下载" onClick={() => action('cancelQueuedUpload', job.key)}>取消上传</button>}
      {job.status === 'cancelled' && <button className="secondary" onClick={() => action('retryHuaweiUpload', job.key)}>恢复上传</button>}
      {job.status === 'waiting-login' && <button className="secondary" onClick={() => action('retryHuaweiUpload', job.key)}>打开登录窗口</button>}
      {canRestartHuaweiUpload(job) && <button className="secondary" onClick={onRestart}>重新上传</button>}
      {job.status === 'failed' && job.projectId && <button className="secondary" onClick={() => action('retryHuaweiUpload', job.key)}>继续上次上传</button>}
      {job.status === 'failed' && !job.projectId && hwtFiles.length > 0 &&
        <button className="secondary" onClick={() => action('reselectHuaweiImportMethod', job.key)}>更换导入方式</button>}
      {job.status === 'needs-review' && <button className="secondary" onClick={() => updateDraft({ review: !review })}>
        {review ? '收起核对' : directImport ? '核对导入结果' : '核对创建结果'}
      </button>}
      {job.projectId && (job.status === 'done' || job.status === 'failed') &&
        <button className="secondary" onClick={() => action('openHuaweiProject', job.key)}><Icon name="external" />打开华为作品</button>}
    </div>
  </>;
}

createRoot(document.getElementById('root')!).render(<PreviewProvider><App /></PreviewProvider>);
