import { describe, expect, it } from 'vitest';
import { canCancelUpload, hideCompleted } from './task-history';
import type { Group, Job, HuaweiUploadJob } from '../shared/types';
import { initialFilter, selectTasks, taskTime, uploadStage, visibleHistory } from '../renderer/tasks';

const group: Group = { taskId: 'aBC014', platform: 'huawei', versionKey: 'V981', items: [], components: [],
  producer: '七月', owner: '作者', title: '奶绒时光', pendingCount: 1 };
const createdAt = '2026-12-12T13:00:00';
const updatedAt = '2026-12-12T13:01:03';
const download: Job = { key: 'one', group, createdAt, updatedAt, received: 100, total: 100, progress: 1,
  status: 'done', stage: '归档完成', archivePath: 'folder' };
const upload: HuaweiUploadJob = { key: 'one', group, status: 'done', stage: '已保存', projectId: 'project' };

describe('任务中心', () => {
  it('搜索作品、制作人、任务标识和版本，状态筛选保留搜索范围的统计', () => {
    const tasks: HuaweiUploadJob[] = [upload, { ...upload, status: 'waiting-login' }, { ...upload, status: 'waiting-method' },
      { ...upload, status: 'needs-review' }, { ...upload, status: 'queued' }, { ...upload, status: 'running' }];
    for (const query of ['奶绒', '七月', ' abc014 ', 'V98', '作者']) {
      const { items, counts } = selectTasks(tasks, { query, status: 'attention' });
      expect(items).toHaveLength(3);
      expect(counts).toMatchObject({ attention: 3, all: 6, queued: 1, running: 1 });
    }
    expect(selectTasks(tasks, initialFilter).items.map(t => t.status)).toEqual([
      'running', 'waiting-login', 'waiting-method', 'needs-review', 'queued', 'done',
    ]);
    expect(tasks[0]).toBe(upload);
    expect(selectTasks(tasks, { query: 'missing', status: 'all' }).items).toHaveLength(0);
  });
  it('只清理所选标签的已完成记录，保留关联、未完成和确认期间变化的任务', () => {
    const data = { jobs: [{ ...download }], uploads: [{ ...upload }, { ...upload, key: 'two', status: 'queued' as const }] };
    const entries = [{ key: 'one' }, { key: 'two' }];
    expect(hideCompleted(data, { tab: 'uploads', entries })).toBe(1);
    expect(visibleHistory(data.uploads).map(t => t.key)).toEqual(['two']);
    expect(data.uploads[0].projectId).toBe('project');
    expect(hideCompleted(data, { tab: 'downloads', entries })).toBe(0);
    expect(visibleHistory(data.jobs)).toHaveLength(1);
    expect(hideCompleted(data, { tab: 'downloads', entries: [{ key: 'one', updatedAt }] })).toBe(1);
    expect(visibleHistory(data.jobs)).toHaveLength(0);
    expect(data.jobs[0].archivePath).toBe('folder');
    expect(() => hideCompleted(data, { tab: 'bad', entries })).toThrow();
  });
  it('仅允许取消尚未执行的排队上传', () => {
    const queued = { ...upload, status: 'queued' as const };
    expect(canCancelUpload(queued)).toBe(true);
    expect(canCancelUpload(queued, queued)).toBe(false);
    for (const status of ['running', 'waiting-login', 'needs-review', 'failed', 'done'] as const)
      expect(canCancelUpload({ ...upload, status })).toBe(false);
  });
  it('不推断旧任务时间，显示新任务总耗时与实际上传阶段', () => {
    expect(taskTime(upload)).toBeNull();
    expect(taskTime(download)?.detail).toContain('1分3秒');
    expect(taskTime({ ...download, status: 'running' })?.label).toBe('创建 12/12 13:00');
    expect(uploadStage({ ...upload, status: 'running', stage: '写入并核对 XML 3/5' })).toContain('3/5');
    expect(uploadStage({ ...upload, status: 'waiting-method', hwtFiles: ['a', 'b'] })).toContain('HWT');
  });
});
