import type { Job, Platform } from '../shared/types';

export const platformName: Record<Platform, string> = { xiaomi: '小米', oppo: 'OPPO', honor: '荣耀', vivo: 'vivo', huawei: '华为' };
export const statusName: Record<Job['status'], string> = {
  queued: '等待中', running: '进行中', paused: '已暂停', done: '已完成', failed: '失败', cancelled: '已取消',
};

export function jobProgress(job: Job) {
  if (job.status === 'paused') return { label: '已暂停', percent: job.stage.includes('下载') && job.total > 0
    ? Math.min(100, Math.floor(job.received / job.total * 100)) : null };
  if (job.stage === '写入归档' && job.status === 'running') return { label: job.stage, percent: null };
  if (job.status !== 'running') return { label: statusName[job.status], percent: null };
  if (job.stage.includes('解压')) return { label: '解压中', percent: null };
  if (job.stage.includes('下载')) {
    const percent = job.total > 0 ? Math.min(100, Math.max(0, Math.floor(job.received / job.total * 100))) : null;
    return { label: percent === 100 ? '校验中' : '下载中', percent: percent === 100 ? null : percent };
  }
  return { label: '准备中', percent: null };
}
