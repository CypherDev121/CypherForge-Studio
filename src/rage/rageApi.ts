export interface RageStatus {
  rage: { path: string; available: boolean; version: string | null };
  game: { root: string; exe: string; edition: string } | null;
  cacheRoot: string;
}

export interface RageJob<T = unknown> {
  id: string;
  kind: string;
  status: 'running' | 'completed' | 'failed';
  createdAt: string;
  finishedAt: string | null;
  logTail: string;
  error: string | null;
  result: T | null;
}

export interface CatalogResult {
  id: number;
  key: string;
  kind: string;
  name: string | null;
  member?: string | null;
  inner_path?: string;
  archive?: { rel?: string; tier?: string; dlc_pack?: string | null };
  bounds?: { size?: number[] };
  triangles?: number;
  textures?: { diffuse?: string | null };
}

export interface CatalogSearchResponse {
  results: CatalogResult[];
  coverage?: { results?: number; catalogue_items?: number };
}

export interface CatalogExportResponse {
  id: number;
  key: string;
  bytes: number;
  url: string;
  thumbUrl: string | null;
}

export interface RpfHit {
  archive: string;
  path: string;
  name: string;
  size: number;
  kind: string;
}

export interface ExtractedRpfFile {
  name: string;
  relativePath: string;
  size: number;
  url: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers
    }
  });
  const text = await response.text();
  let payload: unknown = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { error: text.slice(0, 500) };
    }
  }
  if (!response.ok) {
    const message = typeof payload === 'object' && payload && 'error' in payload
      ? String((payload as { error: unknown }).error)
      : `Erreur HTTP ${response.status}`;
    const details = typeof payload === 'object' && payload && 'details' in payload
      ? String((payload as { details: unknown }).details)
      : '';
    throw new Error(details ? `${message}\n${details}` : message);
  }
  return payload as T;
}

export function getRageStatus(): Promise<RageStatus> {
  return request<RageStatus>('/api/rage/status');
}

export function getCatalogInfo(): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>('/api/rage/catalog/info');
}

export async function startCatalogBuild(): Promise<RageJob> {
  const response = await request<{ job: RageJob }>('/api/rage/catalog/build', { method: 'POST', body: '{}' });
  return response.job;
}

export async function getJob<T = unknown>(id: string): Promise<RageJob<T>> {
  const response = await request<{ job: RageJob<T> }>(`/api/rage/jobs/${encodeURIComponent(id)}`);
  return response.job;
}

export async function pollJob<T = unknown>(id: string, onUpdate?: (job: RageJob<T>) => void): Promise<RageJob<T>> {
  for (;;) {
    const job = await getJob<T>(id);
    onUpdate?.(job);
    if (job.status !== 'running') return job;
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
}

export function searchCatalog(query: string, limit = 20): Promise<CatalogSearchResponse> {
  return request<CatalogSearchResponse>('/api/rage/catalog/search', {
    method: 'POST',
    body: JSON.stringify({ query, limit })
  });
}

export function exportCatalogModel(key: string, id: number): Promise<CatalogExportResponse> {
  return request<CatalogExportResponse>('/api/rage/catalog/export', {
    method: 'POST',
    body: JSON.stringify({ key, id })
  });
}

export async function startRpfSearch(pattern: string, limit = 100): Promise<RageJob<RpfHit[]>> {
  const response = await request<{ job: RageJob<RpfHit[]> }>('/api/rage/rpf/search', {
    method: 'POST',
    body: JSON.stringify({ pattern, limit })
  });
  return response.job;
}

export async function extractRpfHits(hits: RpfHit[]): Promise<{ batchId: string; totalBytes?: number; files: ExtractedRpfFile[] }> {
  return request('/api/rage/rpf/extract', {
    method: 'POST',
    body: JSON.stringify({ hits })
  });
}

export async function assembleMlo(hits: RpfHit[]): Promise<{
  batchId: string;
  totalBytes?: number;
  files: ExtractedRpfFile[];
  plan?: { mloInstances?: string[]; ytyp?: string[]; count?: number; unresolved?: string[] };
}> {
  return request('/api/rage/mlo/assemble', {
    method: 'POST',
    body: JSON.stringify({ hits })
  });
}
