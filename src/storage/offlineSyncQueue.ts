import type { StorageProviderType } from '../types/storage';

const OFFLINE_QUEUE_KEY = 'mizwork-offline-sync-queue-v1';

export interface OfflineSyncQueueState {
  version: 1;
  provider: StorageProviderType;
  dirtyProjectIds: string[];
  deletedProjectIds: string[];
  workspacesDirty: boolean;
  updatedAt: string;
}

function emptyQueue(provider: StorageProviderType = 'local'): OfflineSyncQueueState {
  return {
    version: 1,
    provider,
    dirtyProjectIds: [],
    deletedProjectIds: [],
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
    return {
      version: 1,
      provider,
      dirtyProjectIds: Array.isArray(parsed.dirtyProjectIds)
        ? Array.from(new Set(parsed.dirtyProjectIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
        : [],
      deletedProjectIds: Array.isArray(parsed.deletedProjectIds)
        ? Array.from(new Set(parsed.deletedProjectIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
        : [],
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
    const payload: OfflineSyncQueueState = {
      version: 1,
      provider: queue.provider,
      dirtyProjectIds: dirty,
      deletedProjectIds: deleted,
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
