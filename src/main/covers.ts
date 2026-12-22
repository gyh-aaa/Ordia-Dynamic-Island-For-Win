import type { Settings } from '../shared/types';
import { coverHost, coverScheme, isPreviewPath } from '../shared/covers';
import { request, serviceOrigin } from './network';

const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);
const maxBytes = 6 * 1024 * 1024;

export async function coverResponse(settings: Settings, incoming: Request): Promise<Response> {
  try {
    const url = new URL(incoming.url);
    const origin = serviceOrigin(settings.serviceUrl);
    const sources = url.searchParams.getAll('from');
    if (incoming.method !== 'GET' || url.protocol !== `${coverScheme}:` || url.host !== coverHost ||
        url.username || url.password || url.hash || sources.length !== 1 || sources[0] !== settings.serviceUrl) {
      return new Response(null, { status: 404 });
    }
    // Only the preview version belongs to the workbench. "from" is local to the app.
    url.searchParams.delete('from');
    const path = url.pathname + url.search;
    if (!isPreviewPath(path)) return new Response(null, { status: 404 });
    const preview = await request(settings, new URL(path, origin), 'GET', undefined, 10000);
    const type = preview.headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
    if (!type || !imageTypes.has(type) || Number(preview.headers['content-length']) > maxBytes) {
      preview.destroy();
      return new Response(null, { status: 415 });
    }

    let bytes = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of preview) {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        preview.destroy();
        return new Response(null, { status: 413 });
      }
      chunks.push(chunk);
    }
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(Buffer.concat(chunks, bytes)), {
      headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
