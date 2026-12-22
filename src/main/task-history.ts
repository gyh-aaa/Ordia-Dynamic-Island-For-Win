import type { HuaweiUploadJob, Snapshot } from '../shared/types';

export function canCancelUpload(job: HuaweiUploadJob, running?: HuaweiUploadJob) {
  return job.status === 'queued' && job !== running;
}

// Keep archive deduplication and Huawei project links even after the task leaves history.
export function hideCompleted(data: Pick<Snapshot, 'jobs' | 'uploads'>, request: unknown) {
  const { tab, entries } = (request ?? {}) as { tab?: unknown; entries?: unknown };
  if ((tab !== 'downloads' && tab !== 'uploads') || !Array.isArray(entries)) throw new Error('无效的任务清理请求');
  const selected = new Map<string, string | undefined>();
  for (const entry of entries) {
    if (typeof entry?.key !== 'string' || (entry.updatedAt !== undefined && typeof entry.updatedAt !== 'string')) {
      throw new Error('无效的任务记录');
    }
    selected.set(entry.key, entry.updatedAt);
  }
  let count = 0;
  for (const task of tab === 'downloads' ? data.jobs : data.uploads) {
    if (task.status !== 'done' || task.historyHidden || !selected.has(task.key) || selected.get(task.key) !== task.updatedAt) continue;
    task.historyHidden = true;
    count++;
  }
  return count;
}
