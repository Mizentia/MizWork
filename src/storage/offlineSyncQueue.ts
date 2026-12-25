import type { StorageProviderType } from '../types/storage';

const OFFLINE_QUEUE_KEY = 'mizwork-offline-sync-queue-v1';

export interface OfflineDeletedProjectMeta {
  name: string;
  color: string;
  cardCount: number;
  deletedAt: string;
}

export interface OfflineSyncQueueState {
  version: 1;
  provider: StorageProviderType;
  /** Only cloud-origin projects (syncOrigin === 'cloud') modified while offline */
  dirtyProjectIds: string[];
  /** Only cloud-origin projects (syncOrigin === 'cloud') deleted while offline */
  deletedProjectIds: string[];
  /** Metadata for deleted cloud projects so confirmation modal can display them cleanly */
  deletedProjectMeta: Record<string, OfflineDeletedProjectMeta>;
  /** Snapshot of each cloud project's last-known cloud updatedAt before offline edit */
  baselineUpdatedAt: Record<string, string>;
  workspacesDirty: boolean;
  updatedAt: string;
}

function emptyQueue(provider: StorageProviderType = 'local'): OfflineSyncQueueState {
  return {
    version: 1,
    provider,
    dirtyProjectIds: [],
    deletedProjectIds: [],
    deletedProjectMeta: {},
    baselineUpdatedAt: {},
    workspacesDirty: false,
    updatedAt: new Date().toISOString(),
  };
}

export function readOfflineSyncQueue(expectedProvider?: StorageProviderType): OfflineSyncQueueState {
  if (typeof window === 'undefined') return emptyQueue(expectedProvider);
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return emptyQueue(expectedProvider);
    const parsed = JSON.parse(raw) as Partial<OfflineSyncQueueState>;
    const provider = parsed.provider ?? 'local';
    if (expectedProvider && provider !== expectedProvider) {
      return emptyQueue(expectedProvider);
    }
    const dirtyProjectIds = Array.isArray(parsed.dirtyProjectIds)
      ? Array.from(
          new Set(
            parsed.dirtyProjectIds.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0
            )
          )
        )
      : [];
    const deletedProjectIds = Array.isArray(parsed.deletedProjectIds)
      ? Array.from(
          new Set(
            parsed.deletedProjectIds.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0
            )
          )
        )
      : [];
    const deletedProjectMeta: Record<string, OfflineDeletedProjectMeta> = {};
    if (parsed.deletedProjectMeta && typeof parsed.deletedProjectMeta === 'object') {
      for (const [k, v] of Object.entries(parsed.deletedProjectMeta)) {
        if (v && typeof v === 'object' && typeof v.name === 'string') {
          deletedProjectMeta[k] = {
            name: v.name,
            color: typeof v.color === 'string' ? v.color : '#6366f1',
            cardCount: typeof v.cardCount === 'number' ? v.cardCount : 0,
            deletedAt: typeof v.deletedAt === 'string' ? v.deletedAt : new Date().toISOString(),
          };
        }
      }
    }
    const baselineUpdatedAt: Record<string, string> = {};
    if (parsed.baselineUpdatedAt && typeof parsed.baselineUpdatedAt === 'object') {
      for (const [k, v] of Object.entries(parsed.baselineUpdatedAt)) {
        if (typeof v === 'string' && v.trim()) {
          baselineUpdatedAt[k] = v;
        }
      }
    }

    return {
      version: 1,
      provider,
      dirtyProjectIds,
      deletedProjectIds,
      deletedProjectMeta,
      baselineUpdatedAt,
      workspacesDirty: Boolean(parsed.workspacesDirty),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return emptyQueue(expectedProvider);
  }
}

export function writeOfflineSyncQueue(queue: {
  provider: StorageProviderType;
  dirtyProjectIds: Iterable<string>;
  deletedProjectIds: Iterable<string>;
  deletedProjectMeta?: Record<string, OfflineDeletedProjectMeta>;
  baselineUpdatedAt?: Record<string, string>;
  workspacesDirty: boolean;
}): number {
  const dirty = Array.from(new Set(queue.dirtyProjectIds)).filter(Boolean);
  const deleted = Array.from(new Set(queue.deletedProjectIds)).filter(Boolean);
  const pendingCount = dirty.length + deleted.length + (queue.workspacesDirty ? 1 : 0);

  if (typeof window === 'undefined') return pendingCount;

  try {
    if (queue.provider === 'local' || pendingCount === 0) {
      window.localStorage.removeItem(OFFLINE_QUEUE_KEY);
      return 0;
    }
    const deletedSet = new Set(deleted);
    const activeSet = new Set([...dirty, ...deleted]);
    const cleanDeletedMeta: Record<string, OfflineDeletedProjectMeta> = {};
    if (queue.deletedProjectMeta) {
      for (const [id, meta] of Object.entries(queue.deletedProjectMeta)) {
        if (deletedSet.has(id)) cleanDeletedMeta[id] = meta;
      }
    }
    const cleanBaseline: Record<string, string> = {};
    if (queue.baselineUpdatedAt) {
      for (const [id, ts] of Object.entries(queue.baselineUpdatedAt)) {
        if (activeSet.has(id) && ts) cleanBaseline[id] = ts;
      }
    }
    const payload: OfflineSyncQueueState = {
      version: 1,
      provider: queue.provider,
      dirtyProjectIds: dirty,
      deletedProjectIds: deleted,
      deletedProjectMeta: cleanDeletedMeta,
      baselineUpdatedAt: cleanBaseline,
      workspacesDirty: queue.workspacesDirty,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors
  }

  return pendingCount;
}

export function clearOfflineSyncQueue(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(OFFLINE_QUEUE_KEY);
  } catch {
    // ignore
  }
}

export function getOfflinePendingCount(provider: StorageProviderType): number {
  if (provider === 'local') return 0;
  const q = readOfflineSyncQueue(provider);
  return q.dirtyProjectIds.length + q.deletedProjectIds.length + (q.workspacesDirty ? 1 : 0);
}

export function isNavigatorOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}
