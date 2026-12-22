import fs from 'node:fs/promises';
import path from 'node:path';
import { ArchiveRecord, HuaweiUploadJob, Job, Settings, isImportPreference } from '../shared/types';

export type Database = { settings: Settings; jobs: Job[]; uploads: HuaweiUploadJob[]; archives: ArchiveRecord[] };
export const defaults: Database = { settings: { serviceUrl: 'http://127.0.0.1:59294', archiveRoot: '', searchRoots: [], pinnedFingerprint: '', retainZip: true, huaweiImportPreference: 'ask' }, jobs: [], uploads: [], archives: [] };
export class Storage {
  data: Database = structuredClone(defaults);
  private pending = Promise.resolve();
  constructor(private file: string) {}
  async load() {
    try {
      const raw = JSON.parse(await fs.readFile(this.file, 'utf8')) as Partial<Database>;
      this.data = {
        settings: { ...defaults.settings, ...raw.settings },
        jobs: Array.isArray(raw.jobs) ? raw.jobs : [],
        uploads: Array.isArray(raw.uploads) ? raw.uploads : [],
        archives: Array.isArray(raw.archives) ? raw.archives : [],
      };
      if (!isImportPreference(this.data.settings.huaweiImportPreference)) this.data.settings.huaweiImportPreference = 'ask';
      for (const job of this.data.jobs) if (job.status === 'running') { job.status = 'queued'; job.stage = '等待重新开始'; job.progress = 0; }
      for (const job of this.data.uploads) {
        if (job.status === 'running' || job.status === 'waiting-login' || job.status === 'waiting-confirm') {
          job.status = job.createPending && !job.projectId ? 'needs-review' : 'queued';
          job.stage = job.status === 'needs-review'
            ? (job.importMethod === 'hwt' ? '请核对 HWT 是否已导入' : '请核对华为作品是否已创建')
            : '等待继续上传';
        }
      }
    } catch (e: any) { if (e?.code !== 'ENOENT') throw new Error('无法读取本地记录：' + e.message); }
  }
  save() {
    this.pending = this.pending.then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const temp = this.file + '.tmp';
      await fs.writeFile(temp, JSON.stringify(this.data, null, 2), 'utf8');
      await fs.rename(temp, this.file);
    });
    return this.pending;
  }
}
