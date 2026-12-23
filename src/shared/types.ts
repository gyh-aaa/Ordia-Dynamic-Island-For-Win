export const PLATFORMS = ['xiaomi', 'oppo', 'honor', 'vivo', 'huawei'] as const;
export type Platform = (typeof PLATFORMS)[number];
export type Group = {
  feedbackSummary?: {open:number;resolved:number;total:number;updatedAt?:string|null};
  taskId: string; platform: Platform; title: string; owner?: string; producer?: string;
  createdAt?: string; items: unknown[]; components: unknown[]; pendingCount: number;
  versionKey: string; snapshotId?: string; canPromote?: boolean; deliveryRevisedAt?: string | null;
};
export type Listing = { schema: string; generatedAt?: string; producers: unknown[]; groups: Group[]; unavailable?: unknown[] };
export type PreparedFile = { path: string; bytes: number; sha256: string };
export type Prepared = {
  id: string; taskId: string; platform: Platform; title: string; folderName: string;
  versionKey: string; files: unknown[]; bytes: number; archiveBytes: number;
  archiveSha256: string; downloadUrl: string; manifestUrl?: string;
};
export type Settings = { serviceUrl: string; archiveRoot: string; searchRoots: string[]; pinnedFingerprint: string; retainZip: boolean; huaweiBrowserPath?: string; huaweiImportPreference?: HuaweiImportPreference };
export type HuaweiBrowserOption = { name: string; executablePath: string };
export type JobStatus = 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled';
export type Job = { key: string; group: Group; status: JobStatus; stage: string; progress: number; received: number; total: number; force?: boolean; error?: string; archivePath?: string; createdAt: string; updatedAt: string; historyHidden?: boolean };
export type ArchiveRecord = { key: string; taskId: string; platform: Platform; versionKey: string; preparedId: string; path: string; sha256: string; archiveBytes: number; verifiedAt: string; retainZip?: boolean; folderName?: string };
export type HuaweiUploadStatus = 'queued' | 'running' | 'waiting-method' | 'waiting-login' | 'waiting-confirm' | 'needs-review' | 'failed' | 'done' | 'cancelled';
export type HuaweiImportMethod = 'cards' | 'hwt';
export const importPreferences = {
  ask: { label: '每次询问', detail: '归档含 HWT 时，在上传任务中选择导入方式。' },
  'prefer-hwt': { label: '优先导入 HWT', detail: '有一个 HWT 时直接导入，多个时请手动选择。没有 HWT 时自动新建卡片。' },
  cards: { label: '始终新建卡片', detail: '忽略 HWT，使用素材和 XML 新建卡片。' },
} as const;
export type HuaweiImportPreference = keyof typeof importPreferences;
export function isImportPreference(value: unknown): value is HuaweiImportPreference {
  return typeof value === 'string' && Object.hasOwn(importPreferences, value);
}
export const radiusLabels = { auto: '智能判断', always: '全部裁剪', never: '全部不裁剪' } as const;
export type HuaweiRadiusMode = keyof typeof radiusLabels;
export function parseRadiusMode(mode: unknown): HuaweiRadiusMode {
  if (mode === undefined) return 'auto';
  if (mode === 'auto' || mode === 'always' || mode === 'never') return mode;
  throw new Error('无效的圆角裁剪选项');
}
export type HuaweiUploadJob = {
  key: string;
  group: Group;
  status: HuaweiUploadStatus;
  createdAt?: string;
  updatedAt?: string;
  historyHidden?: boolean;
  stage: string;
  error?: string;
  projectId?: string;
  createPending?: boolean;
  manuallyLinked?: boolean;
  archiveSha256?: string;
  profileRoot?: string;
  browserPath?: string;
  importMethod?: HuaweiImportMethod;
  importPreference?: HuaweiImportPreference;
  radiusMode?: HuaweiRadiusMode;
  hwtFiles?: string[];
  hwtFile?: string;
  title?: string;
};
export type FolderResult = { path: string; name: string; root: string; producer?: string; title?: string; platform?: string; version?: string };
export type Snapshot = { settings: Settings; jobs: Job[]; uploads: HuaweiUploadJob[]; archives: ArchiveRecord[]; folders: FolderResult[]; indexState: string; queuePaused: boolean };

export const workKey = (g: Pick<Group, 'taskId' | 'platform'>) => `${g.taskId}\u0000${g.platform}`;
export const groupKey = (g: Pick<Group, 'taskId' | 'platform' | 'versionKey'>) => `${workKey(g)}\u0000${g.versionKey}`;
export const canEnqueue = (existing?: Pick<Job, 'status'>) => !existing || !['queued', 'running', 'paused', 'done'].includes(existing.status);
export const canRestartHuaweiUpload = (job: Pick<HuaweiUploadJob, 'status'>) =>
  job.status === 'failed' || job.status === 'done' || job.status === 'needs-review';
export function validGroup(value: unknown): value is Group {
  if (!value || typeof value !== 'object') return false;
  const g = value as Record<string, unknown>;
  return typeof g.taskId === 'string' && g.taskId.length > 0 && g.taskId.length < 256 && PLATFORMS.includes(g.platform as Platform)
    && typeof g.title === 'string' && g.title.length < 512 && typeof g.versionKey === 'string' && g.versionKey.length > 0 && g.versionKey.length < 512
    && (g.owner === undefined || typeof g.owner === 'string') && (g.producer === undefined || typeof g.producer === 'string')
    && Array.isArray(g.items) && Array.isArray(g.components)
    && Number.isSafeInteger(g.pendingCount) && (g.pendingCount as number) >= 0;
}
export function parseListing(value: unknown): Listing {
  if (!value || typeof value !== 'object') throw new Error('列表响应不是对象');
  const v = value as Record<string, unknown>;
  if (v.schema !== 'canvas-test-web-v1' || !Array.isArray(v.groups) || !Array.isArray(v.producers) || !v.groups.every(validGroup))
    throw new Error('工作台列表格式不符合预期');
  return v as Listing;
}
export function parsePrepared(value: unknown): Prepared {
  if (!value || typeof value !== 'object') throw new Error('准备结果不是对象');
  const v = value as Record<string, unknown>;
  for (const k of ['id', 'taskId', 'platform', 'title', 'folderName', 'versionKey', 'archiveSha256', 'downloadUrl'])
    if (typeof v[k] !== 'string' || !v[k]) throw new Error(`准备结果缺少 ${k}`);
  if (!PLATFORMS.includes(v.platform as Platform) || !Array.isArray(v.files)
    || !Number.isSafeInteger(v.archiveBytes) || (v.archiveBytes as number) <= 0
    || !Number.isSafeInteger(v.bytes) || (v.bytes as number) < 0
    || !/^[a-f\d]{64}$/i.test(v.archiveSha256 as string)) throw new Error('准备结果含无效字段');
  return v as Prepared;
}
export function assertPreparedMatches(group: Group, prepared: Prepared) {
  if (group.taskId !== prepared.taskId || group.platform !== prepared.platform || group.versionKey !== prepared.versionKey)
    throw new Error('版本已变化，请刷新工作台列表后重试');
}
