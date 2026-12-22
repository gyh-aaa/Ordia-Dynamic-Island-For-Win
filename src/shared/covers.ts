import type { Group } from './types';

export const coverScheme = 'archive-cover';
export const coverHost = 'workbench';

export function isPreviewPath(value: unknown): value is string {
  return typeof value === 'string' &&
    /^\/api\/component-tests\/previews\/[a-f0-9]{64}(?:\/components\/[\w-]{1,128})?(?:\?v=[a-f0-9]{64})?$/.test(value);
}

export function workCoverPaths(group: Group): string[] {
  const paths = new Set<string>();
  for (const entry of [...group.items, ...group.components]) {
    if (!entry || typeof entry !== 'object' || !('previewUrl' in entry)) continue;
    if (isPreviewPath(entry.previewUrl)) paths.add(entry.previewUrl);
  }
  return [...paths];
}

export function workCoverUrl(path: string, serviceUrl: string): string {
  const url = new URL(`${coverScheme}://${coverHost}${path}`);
  url.searchParams.append('from', serviceUrl);
  return url.href;
}
