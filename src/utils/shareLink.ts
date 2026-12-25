import type { LiveSharePointer, StorageProviderType } from '../types/storage';
import type {
  ActiveShareSession,
  Project,
  ShareAllowedViews,
  ShareImportMode,
  ShareLanguageLock,
  SharePayloadMeta,
  SharePermissions,
  ShareRolePreset,
  ShareThemeLock,
  ViewMode,
  WorkflowCardData,
} from '../types/workflow';
import { base64UrlToBytes, bytesToBase64Url } from './crypto';
import { normalizeImportedProject } from './projectValidation';

export const SHARE_HASH_PREFIX = '#share=';
export const LIVE_HASH_PREFIX = '#live=';
export const SHARE_PAYLOAD_VERSION = 1;

export const PROVIDER_LABELS: Record<StorageProviderType, string> = {
  local: 'Local Browser',
  supabase: 'Supabase',
  firebase: 'Firebase RTDB',
  gdrive: 'Google Drive',
  custom_api: 'Custom REST API',
};

export const FULL_LOCAL_PERMISSIONS: SharePermissions = {
  role: 'editor',
  allowEditCards: true,
  allowInteractiveCheck: true,
  allowInspectDetails: true,
  allowExpandedCards: true,
  allowDragAndDrop: true,
  allowPanAndZoom: true,
  allowDownloadJson: true,
  allowDownloadImage: true,
  allowImportCopy: true,
  importMode: 'full_clone',
  allowLiveWriteBack: true,
  allowedViews: 'both',
  defaultView: 'diagram',
  themeMode: 'user',
  languageMode: 'user',
  showSearchAndFilters: true,
  showMiniMap: true,
  showProgressStats: true,
};

export const VIEW_ONLY_LOCAL_PERMISSIONS: SharePermissions = {
  ...FULL_LOCAL_PERMISSIONS,
  role: 'viewer',
  allowEditCards: false,
  allowInteractiveCheck: false,
  allowDragAndDrop: false,
  allowInspectDetails: true,
  allowExpandedCards: true,
  allowPanAndZoom: true,
  allowLiveWriteBack: false,
};

export const ROLE_PRESET_PERMISSIONS: Record<
  Exclude<ShareRolePreset, 'custom'>,
  SharePermissions
> = {
  viewer: {
    role: 'viewer',
    allowEditCards: false,
    allowInteractiveCheck: false,
    allowInspectDetails: true,
    allowExpandedCards: false,
    allowDragAndDrop: false,
    allowPanAndZoom: true,
    allowDownloadJson: false,
    allowDownloadImage: false,
    allowImportCopy: false,
    importMode: 'none',
    allowLiveWriteBack: false,
    allowedViews: 'both',
    defaultView: 'diagram',
    themeMode: 'user',
    languageMode: 'user',
    showSearchAndFilters: true,
    showMiniMap: false,
    showProgressStats: true,
  },
  reviewer: {
    role: 'reviewer',
    allowEditCards: false,
    allowInteractiveCheck: true,
    allowInspectDetails: true,
    allowExpandedCards: false,
    allowDragAndDrop: false,
    allowPanAndZoom: true,
    allowDownloadJson: false,
    allowDownloadImage: true,
    allowImportCopy: false,
    importMode: 'none',
    allowLiveWriteBack: true,
    allowedViews: 'both',
    defaultView: 'diagram',
    themeMode: 'user',
    languageMode: 'user',
    showSearchAndFilters: true,
    showMiniMap: true,
    showProgressStats: true,
  },
  editor: {
    role: 'editor',
    allowEditCards: true,
    allowInteractiveCheck: true,
    allowInspectDetails: true,
    allowExpandedCards: false,
    allowDragAndDrop: true,
    allowPanAndZoom: true,
    allowDownloadJson: true,
    allowDownloadImage: true,
    allowImportCopy: true,
    importMode: 'full_clone',
    allowLiveWriteBack: true,
    allowedViews: 'both',
    defaultView: 'diagram',
    themeMode: 'user',
    languageMode: 'user',
    showSearchAndFilters: true,
    showMiniMap: true,
    showProgressStats: true,
  },
};

export const SHARE_ROLE_LABELS: Record<ShareRolePreset, string> = {
  viewer: 'View Only',
  reviewer: 'Reviewer',
  editor: 'Sandbox Editor',
  custom: 'Custom',
};

const PRESET_CHECK_KEYS: (keyof SharePermissions)[] = [
  'allowEditCards',
  'allowInteractiveCheck',
  'allowInspectDetails',
  'allowExpandedCards',
  'allowDragAndDrop',
  'allowPanAndZoom',
  'allowDownloadJson',
  'allowDownloadImage',
  'allowImportCopy',
  'allowedViews',
  'showSearchAndFilters',
  'showMiniMap',
  'showProgressStats',
];

export function detectRolePreset(perms: SharePermissions): ShareRolePreset {
  const candidates: Exclude<ShareRolePreset, 'custom'>[] = ['viewer', 'reviewer', 'editor'];
  for (const key of candidates) {
    const preset = ROLE_PRESET_PERMISSIONS[key];
    if (PRESET_CHECK_KEYS.every((field) => perms[field] === preset[field])) {
      return key;
    }
  }
  return 'custom';
}

export function getEffectivePermissions(
  sharedSession: ActiveShareSession | null,
  viewOnlyMode = false
): SharePermissions {
  if (sharedSession) return sharedSession.permissions;
  return viewOnlyMode ? VIEW_ONLY_LOCAL_PERMISSIONS : FULL_LOCAL_PERMISSIONS;
}

export function isShareHash(hash: string): boolean {
  const trimmed = hash.trim();
  return trimmed.startsWith(SHARE_HASH_PREFIX) && trimmed.length > SHARE_HASH_PREFIX.length;
}

export function isLiveShareHash(hash: string): boolean {
  const trimmed = hash.trim();
  return trimmed.startsWith(LIVE_HASH_PREFIX) && trimmed.length > LIVE_HASH_PREFIX.length;
}

export function isAnyShareHash(hash: string): boolean {
  return isShareHash(hash) || isLiveShareHash(hash);
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function encodeLiveShareUrl(pointer: LiveSharePointer): string {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(pointer));
  const encoded = bytesToBase64Url(jsonBytes);
  const hash = `${LIVE_HASH_PREFIX}v1.${encoded}`;
  const originAndPath =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';
  return `${originAndPath}${hash}`;
}

export function decodeLiveShareHash(
  rawHash: string
): { ok: true; pointer: LiveSharePointer } | { ok: false; error: string } {
  const trimmed = rawHash.trim();
  const body = trimmed.startsWith(LIVE_HASH_PREFIX)
    ? trimmed.slice(LIVE_HASH_PREFIX.length)
    : trimmed;

  if (!body.startsWith('v1.') || body.length <= 5) {
    return { ok: false, error: 'Unsupported or incomplete live share link format.' };
  }

  let parsed: unknown;
  try {
    const bytes = base64UrlToBytes(body.slice(3));
    const json = new TextDecoder().decode(bytes);
    parsed = JSON.parse(json) as unknown;
  } catch {
    return { ok: false, error: 'Live share link data is corrupted.' };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid live share pointer payload.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1 || typeof obj.t !== 'string' || !obj.t.trim()) {
    return { ok: false, error: 'Invalid live share token or version.' };
  }

  const token = obj.t.trim();
  const provider = obj.p;

  if (provider === 'supabase') {
    if (
      typeof obj.url !== 'string' ||
      !isValidHttpUrl(obj.url.trim()) ||
      typeof obj.key !== 'string' ||
      !obj.key.trim()
    ) {
      return { ok: false, error: 'Invalid Supabase endpoint or public key in share link.' };
    }
    return {
      ok: true,
      pointer: {
        v: 1,
        p: 'supabase',
        url: obj.url.trim().replace(/\/+$/, ''),
        key: obj.key.trim(),
        t: token,
      },
    };
  }

  if (provider === 'firebase') {
    if (typeof obj.url !== 'string' || !isValidHttpUrl(obj.url.trim())) {
      return { ok: false, error: 'Invalid Firebase database URL in share link.' };
    }
    return {
      ok: true,
      pointer: {
        v: 1,
        p: 'firebase',
        url: obj.url.trim().replace(/\/+$/, ''),
        t: token,
      },
    };
  }

  if (provider === 'gdrive') {
    if (typeof obj.fid !== 'string' || !obj.fid.trim()) {
      return { ok: false, error: 'Missing Google Drive file reference in share link.' };
    }
    return {
      ok: true,
      pointer: {
        v: 1,
        p: 'gdrive',
        fid: obj.fid.trim(),
        ...(typeof obj.key === 'string' && obj.key.trim() ? { key: obj.key.trim() } : {}),
        t: token,
      },
    };
  }

  if (provider === 'custom_api') {
    if (typeof obj.url !== 'string' || !isValidHttpUrl(obj.url.trim())) {
      return { ok: false, error: 'Invalid custom API URL in share link.' };
    }
    return {
      ok: true,
      pointer: {
        v: 1,
        p: 'custom_api',
        url: obj.url.trim().replace(/\/+$/, ''),
        t: token,
      },
    };
  }

  return { ok: false, error: 'Unknown storage provider in live share link.' };
}

export function clampDefaultView(allowedViews: ShareAllowedViews, defaultView: ViewMode): ViewMode {
  if (allowedViews === 'diagram') return 'diagram';
  if (allowedViews === 'board') return 'board';
  return defaultView === 'board' ? 'board' : 'diagram';
}

export function sanitizePermissions(raw: unknown): SharePermissions {
  const obj =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const bool = (key: string, fallback: boolean) =>
    typeof obj[key] === 'boolean' ? (obj[key] as boolean) : fallback;

  const allowedViews: ShareAllowedViews =
    obj.allowedViews === 'diagram' || obj.allowedViews === 'board' || obj.allowedViews === 'both'
      ? obj.allowedViews
      : 'both';

  const rawDefaultView: ViewMode = obj.defaultView === 'board' ? 'board' : 'diagram';
  const defaultView = clampDefaultView(allowedViews, rawDefaultView);

  const themeMode: ShareThemeLock =
    obj.themeMode === 'light' || obj.themeMode === 'dark' || obj.themeMode === 'user'
      ? obj.themeMode
      : 'user';

  const languageMode: ShareLanguageLock =
    obj.languageMode === 'en' || obj.languageMode === 'bn' || obj.languageMode === 'user'
      ? obj.languageMode
      : 'user';

  const rawAllowImportCopy = bool('allowImportCopy', false);
  const importMode: ShareImportMode =
    obj.importMode === 'none' ||
    obj.importMode === 'readonly_copy' ||
    obj.importMode === 'full_clone'
      ? obj.importMode
      : rawAllowImportCopy
      ? 'full_clone'
      : 'none';
  const allowImportCopy = importMode !== 'none';

  const allowEditCards = bool('allowEditCards', false);
  const allowInteractiveCheck = bool('allowInteractiveCheck', false);
  const allowDragAndDrop = bool('allowDragAndDrop', false);

  const base: SharePermissions = {
    role: 'custom',
    allowEditCards,
    allowInteractiveCheck,
    allowInspectDetails: bool('allowInspectDetails', true),
    allowExpandedCards: bool('allowExpandedCards', false),
    allowDragAndDrop,
    allowPanAndZoom: bool('allowPanAndZoom', true),
    allowDownloadJson: bool('allowDownloadJson', false),
    allowDownloadImage: bool('allowDownloadImage', false),
    allowImportCopy,
    importMode,
    allowLiveWriteBack: bool(
      'allowLiveWriteBack',
      allowEditCards || allowInteractiveCheck || allowDragAndDrop
    ),
    allowedViews,
    defaultView,
    themeMode,
    languageMode,
    showSearchAndFilters: bool('showSearchAndFilters', true),
    showMiniMap: bool('showMiniMap', false),
    showProgressStats: bool('showProgressStats', true),
  };

  return {
    ...base,
    role: detectRolePreset(base),
  };
}

function compactCardData(data: WorkflowCardData): Record<string, unknown> {
  const out: Record<string, unknown> = {
    title: data.title,
    cardType: data.cardType,
    status: data.status,
    priority: data.priority,
    color: data.color,
  };

  if (data.description) out.description = data.description;
  if (data.assignee) out.assignee = data.assignee;
  if (data.dueDate) out.dueDate = data.dueDate;
  if (data.tags && data.tags.length > 0) out.tags = data.tags;
  if (data.subtasks && data.subtasks.length > 0) out.subtasks = data.subtasks;
  if (data.estimate) out.estimate = data.estimate;
  if (data.researchQuestion) out.researchQuestion = data.researchQuestion;
  if (data.keyFindings && data.keyFindings.length > 0) out.keyFindings = data.keyFindings;
  if (data.confidence) out.confidence = data.confidence;
  if (data.organizedItems && data.organizedItems.length > 0) {
    out.organizedItems = data.organizedItems;
  }
  if (data.hubCategory) out.hubCategory = data.hubCategory;
  if (data.milestoneMetric) out.milestoneMetric = data.milestoneMetric;
  if (data.phaseLabel) out.phaseLabel = data.phaseLabel;
  if (data.decisionOptions && data.decisionOptions.length > 0) {
    out.decisionOptions = data.decisionOptions;
  }
  if (data.decisionOutcome) out.decisionOutcome = data.decisionOutcome;
  if (data.decisionImpact) out.decisionImpact = data.decisionImpact;
  if (data.noteTone) out.noteTone = data.noteTone;
  if (data.pinned) out.pinned = true;
  if (data.links && data.links.length > 0) out.links = data.links;

  return out;
}

export function compactProjectForShare(project: Project): Record<string, unknown> {
  const out: Record<string, unknown> = {
    name: project.name,
    color: project.color,
    nodes: project.nodes.map((n) => ({
      id: n.id,
      position: {
        x: Math.round(n.position.x),
        y: Math.round(n.position.y),
      },
      data: compactCardData(n.data),
    })),
    edges: project.edges.map((e) => {
      const compactEdge: Record<string, unknown> = {
        id: e.id,
        source: e.source,
        target: e.target,
      };
      if (e.sourceHandle && e.sourceHandle !== 'right') compactEdge.sourceHandle = e.sourceHandle;
      if (e.targetHandle && e.targetHandle !== 'left') compactEdge.targetHandle = e.targetHandle;
      if (typeof e.label === 'string' && e.label.trim()) compactEdge.label = e.label.trim();
      if (e.type && e.type !== 'smoothstep') compactEdge.type = e.type;
      if (e.animated === false) compactEdge.animated = false;
      if (e.style && (e.style.stroke || e.style.strokeDasharray)) {
        compactEdge.style = {
          ...(e.style.stroke ? { stroke: e.style.stroke } : {}),
          ...(e.style.strokeDasharray ? { strokeDasharray: e.style.strokeDasharray } : {}),
        };
      }
      return compactEdge;
    }),
  };

  if (project.description) out.description = project.description;
  if (project.boardColumnOrder && project.boardColumnOrder.length > 0) {
    out.boardColumnOrder = project.boardColumnOrder;
  }

  return out;
}

export function expandSharedProject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.nodes) || !Array.isArray(obj.edges)) return null;

  return {
    ...obj,
    edges: obj.edges.map((item) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) return item;
      const e = item as Record<string, unknown>;
      return {
        ...e,
        sourceHandle: typeof e.sourceHandle === 'string' ? e.sourceHandle : 'right',
        targetHandle: typeof e.targetHandle === 'string' ? e.targetHandle : 'left',
        type: typeof e.type === 'string' ? e.type : 'smoothstep',
        animated: typeof e.animated === 'boolean' ? e.animated : true,
      };
    }),
  };
}

async function readStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalLen = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLen += value.byteLength;
    }
  }

  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

async function deflateBytes(input: Uint8Array): Promise<Uint8Array | null> {
  const CStream = (
    globalThis as unknown as {
      CompressionStream?: new (format: string) => {
        readable: ReadableStream<Uint8Array>;
        writable: WritableStream<Uint8Array>;
      };
    }
  ).CompressionStream;
  if (!CStream) return null;

  try {
    const cs = new CStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    const writePromise = writer.write(copy).then(() => writer.close());
    const [compressed] = await Promise.all([readStreamBytes(cs.readable), writePromise]);
    return compressed;
  } catch {
    return null;
  }
}

async function inflateBytes(input: Uint8Array): Promise<Uint8Array | null> {
  const DStream = (
    globalThis as unknown as {
      DecompressionStream?: new (format: string) => {
        readable: ReadableStream<Uint8Array>;
        writable: WritableStream<Uint8Array>;
      };
    }
  ).DecompressionStream;
  if (!DStream) return null;

  try {
    const ds = new DStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    const writePromise = writer.write(copy).then(() => writer.close());
    const [decompressed] = await Promise.all([readStreamBytes(ds.readable), writePromise]);
    return decompressed;
  } catch {
    return null;
  }
}

export async function encodeSharePayload(
  project: Project,
  permissions: SharePermissions,
  meta?: { shareLabel?: string; expiresAt?: string }
): Promise<{ url: string; hash: string; byteLength: number; compressed: boolean }> {
  const normalizedPerms: SharePermissions = {
    ...permissions,
    role: detectRolePreset(permissions),
    defaultView: clampDefaultView(permissions.allowedViews, permissions.defaultView),
  };

  const wireMeta: Record<string, unknown> = {
    version: SHARE_PAYLOAD_VERSION,
    sharedAt: new Date().toISOString(),
  };
  if (meta?.shareLabel?.trim()) wireMeta.shareLabel = meta.shareLabel.trim();
  if (meta?.expiresAt?.trim()) wireMeta.expiresAt = meta.expiresAt.trim();

  const wirePayload = {
    v: SHARE_PAYLOAD_VERSION,
    m: wireMeta,
    p: normalizedPerms,
    d: compactProjectForShare(project),
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(wirePayload));
  const compressedBytes = await deflateBytes(jsonBytes);
  const useCompressed = Boolean(compressedBytes && compressedBytes.byteLength < jsonBytes.byteLength);
  const encodedBody = bytesToBase64Url(useCompressed && compressedBytes ? compressedBytes : jsonBytes);
  const hash = `${SHARE_HASH_PREFIX}${useCompressed ? 'z1' : 'r1'}.${encodedBody}`;

  const originAndPath =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';
  const url = `${originAndPath}${hash}`;

  return {
    url,
    hash,
    byteLength: url.length,
    compressed: useCompressed,
  };
}

let shareUidCounter = 0;
const shareUid = (prefix: string) => {
  shareUidCounter += 1;
  return `${prefix}-sh-${shareUidCounter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
};

export async function decodeShareHash(
  rawHash: string
): Promise<
  | {
      ok: true;
      project: Project;
      permissions: SharePermissions;
      meta: SharePayloadMeta;
      expired: boolean;
    }
  | { ok: false; error: string }
> {
  const trimmed = rawHash.trim();
  const payloadStr = trimmed.startsWith(SHARE_HASH_PREFIX)
    ? trimmed.slice(SHARE_HASH_PREFIX.length)
    : trimmed;

  if (!payloadStr || payloadStr.length < 4) {
    return { ok: false, error: 'Share link is empty or incomplete.' };
  }

  let mode: 'z1' | 'r1' | null = null;
  let body = '';
  if (payloadStr.startsWith('z1.')) {
    mode = 'z1';
    body = payloadStr.slice(3);
  } else if (payloadStr.startsWith('r1.')) {
    mode = 'r1';
    body = payloadStr.slice(3);
  } else {
    return { ok: false, error: 'Unsupported share link format.' };
  }

  let parsed: unknown;
  try {
    const rawBytes = base64UrlToBytes(body);
    let jsonBytes: Uint8Array;
    if (mode === 'z1') {
      const inflated = await inflateBytes(rawBytes);
      if (!inflated) {
        return {
          ok: false,
          error: 'Could not decompress this share link in your browser.',
        };
      }
      jsonBytes = inflated;
    } else {
      jsonBytes = rawBytes;
    }
    const jsonText = new TextDecoder().decode(jsonBytes);
    parsed = JSON.parse(jsonText) as unknown;
  } catch {
    return { ok: false, error: 'Share link data is damaged or corrupted.' };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid share payload structure.' };
  }

  const envelope = parsed as Record<string, unknown>;
  const rawMeta =
    typeof envelope.m === 'object' && envelope.m !== null && !Array.isArray(envelope.m)
      ? (envelope.m as Record<string, unknown>)
      : {};

  const expiresAt =
    typeof rawMeta.expiresAt === 'string' && Number.isFinite(Date.parse(rawMeta.expiresAt))
      ? rawMeta.expiresAt
      : undefined;
  const expired = Boolean(expiresAt && Date.now() > Date.parse(expiresAt));

  const meta: SharePayloadMeta = {
    version: typeof envelope.v === 'number' ? envelope.v : SHARE_PAYLOAD_VERSION,
    sharedAt:
      typeof rawMeta.sharedAt === 'string' && rawMeta.sharedAt
        ? rawMeta.sharedAt
        : new Date().toISOString(),
    ...(typeof rawMeta.shareLabel === 'string' && rawMeta.shareLabel.trim()
      ? { shareLabel: rawMeta.shareLabel.trim() }
      : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };

  const permissions = sanitizePermissions(envelope.p);
  const expanded = expandSharedProject(envelope.d);
  if (!expanded) {
    return { ok: false, error: 'Shared project payload is missing workflow cards.' };
  }

  const normalized = normalizeImportedProject(expanded, 'ws-shared', shareUid, {
    preserveName: true,
  });
  if (!normalized.ok) {
    return { ok: false, error: normalized.error };
  }

  return {
    ok: true,
    project: normalized.project,
    permissions,
    meta,
    expired,
  };
}
