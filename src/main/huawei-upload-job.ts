import type { HuaweiImportPreference, HuaweiRadiusMode, HuaweiUploadJob } from '../shared/types';

export function freshHuaweiUpload({ key, group }: Pick<HuaweiUploadJob, 'key' | 'group'>,
  radiusMode: HuaweiRadiusMode = 'auto', importPreference: HuaweiImportPreference = 'ask'): HuaweiUploadJob {
  return {
    key, group,
    createdAt: new Date().toISOString(),
    status: 'queued',
    stage: '等待归档和校验',
    importPreference,
    radiusMode,
  };
}

// Resolve only after archive verification. A manual choice or a resumed project takes precedence.
export function resolveHuaweiImport(job: HuaweiUploadJob, files: string[]) {
  job.hwtFiles = files;
  if (job.importMethod || job.projectId) return;
  if (!files.length || job.importPreference === 'cards') {
    job.importMethod = 'cards';
  } else if (job.importPreference === 'prefer-hwt' && files.length === 1) {
    job.importMethod = 'hwt';
    job.hwtFile = files[0];
  }
}
