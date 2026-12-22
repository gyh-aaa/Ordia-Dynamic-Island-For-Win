import type { Job, HuaweiUploadJob } from '../shared/types';
import { statusName, jobProgress } from './task-status';

export type Task = Job | HuaweiUploadJob;
export type TaskTab = 'downloads' | 'uploads';
export const filterNames = { all: '全部', running: '进行中', attention: '待处理', queued: '等待中', failed: '失败',
  done: '已完成', cancelled: '已取消', paused: '已暂停' } as const;
export type Filter = keyof typeof filterNames;
export type TaskFilter = { query: string; status: Filter };
export type TaskTarget = { tab: TaskTab; status?: Filter; key?: string };
export const initialFilter: TaskFilter = { query: '', status: 'all' };

export function taskKind(task: Task): Exclude<Filter, 'all'> {
  switch (task.status) {
    case 'waiting-login': case 'waiting-method': case 'waiting-confirm': case 'needs-review': return 'attention';
    default: return task.status;
  }
}

export function countsFor(tasks: Task[]) {
  const counts = { all: tasks.length, running: 0, attention: 0, queued: 0, failed: 0, done: 0, cancelled: 0, paused: 0 };
  for (const task of tasks) counts[taskKind(task)]++;
  return counts;
}

export function visibleHistory<T extends Task>(tasks: T[]) {
  return tasks.filter(t => !t.historyHidden || t.status !== 'done');
}

const rank = { running: 0, attention: 1, queued: 3, paused: 2, done: 4, failed: 4, cancelled: 4 };
export function selectTasks<T extends Task>(tasks: T[], filter: TaskFilter) {
  const term = filter.query.trim().toLowerCase();
  const matches = term ? tasks.filter(({ group }) =>
    [group.title, group.producer, group.owner, group.taskId, group.versionKey].some(value => value?.toLowerCase().includes(term))) : tasks;
  const counts = countsFor(matches);
  const items = matches.filter(t => filter.status === 'all' || taskKind(t) === filter.status)
    .sort((a, b) => rank[taskKind(a)] - rank[taskKind(b)]);
  return { items, counts };
}

export function taskLabel(task: Task) {
  if ('received' in task) return jobProgress(task).label;
  switch (task.status) {
    case 'waiting-login': return '等待登录';
    case 'waiting-confirm': return '待确认';
    case 'waiting-method': return '待选择';
    case 'needs-review': return '待核对';
    default: return statusName[task.status];
  }
}

export function uploadStage(task: HuaweiUploadJob) {
  if (task.status === 'waiting-login') return '请登录华为账号';
  if (task.status === 'needs-review') return task.importMethod === 'hwt' ? '请核对 HWT 导入结果' : '请核对华为作品';
  if (task.status === 'waiting-method') return (task.hwtFiles?.length ?? 0) > 1 ? '请选择 HWT 文件' : '请选择导入方式';
  return task.stage.replace('保存并确认华为云端作品', '保存至华为云端').replace('写入并核对 XML', '核对 XML')
    .replace('请在 Theme Studio 确认 HWT 导入提示', '请确认 HWT 导入提示');
}

export function taskTime(task: Task) {
  const created = Date.parse(task.createdAt ?? '');
  const ended = ['done', 'failed', 'cancelled'].includes(task.status) ? Date.parse(task.updatedAt ?? '') : NaN;
  if (!Number.isFinite(created) && !Number.isFinite(ended)) return null;
  const format = (time: number) => {
    const date = new Date(time);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  const seconds = Math.max(0, Math.floor((ended - created) / 1000));
  const duration = seconds >= 3600 ? `${Math.floor(seconds / 3600)}小时${Math.floor(seconds / 60) % 60}分`
    : seconds >= 60 ? `${Math.floor(seconds / 60)}分${seconds % 60}秒` : seconds ? seconds + '秒' : '不足1秒';
  const start = Number.isFinite(created) ? '创建 ' + format(created) : '';
  const finish = Number.isFinite(ended) ? (task.status === 'done' ? '完成 ' : '结束 ') + format(ended) : '';
  const elapsed = Number.isFinite(seconds) ? duration : '';
  return { label: [finish || start, elapsed].filter(Boolean).join(' · '),
    detail: [start, finish, elapsed && '总耗时 ' + elapsed + '（含等待）'].filter(Boolean).join('  ') };
}
