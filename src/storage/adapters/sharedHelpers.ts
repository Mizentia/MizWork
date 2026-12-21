import type {
  CloudShareRecord,
  OpenLiveShareResult,
  StorageProviderType,
} from '../../types/storage';
import type { Project, SharePayloadMeta, SharePermissions, Workspace } from '../../types/workflow';
import {
  constantTimeEqualStrings,
  decryptPayloadWithPasscode,
  type EncryptedPasscodePayload,
} from '../../utils/crypto';
import { normalizeImportedProject } from '../../utils/projectValidation';
import { clampDefaultView, expandSharedProject, sanitizePermissions } from '../../utils/shareLink';

let remoteUidCounter = 0;

export function remoteUid(prefix: string): string {
  remoteUidCounter += 1;
  return `${prefix}-rm-${Date.now().toString(36)}-${remoteUidCounter.toString(36)}`;
}

export function normalizeBaseUrl(rawUrl: string, label = 'Endpoint URL'): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error(`${label} is required.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${label}: "${trimmed}". Include https:// or http://.`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${label} must use https:// or http://.`);
  }
  return trimmed.replace(/\/+$/, '');
}

function coerceFirebaseArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>);
  }
  return [];
}

export function normalizeWorkspacesFromRemote(raw: unknown): Workspace[] {
  const list = coerceFirebaseArray(raw);
  const out: Workspace[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      icon: typeof obj.icon === 'string' && obj.icon.trim() ? obj.icon.trim() : 'FolderKanban',
      color:
        typeof obj.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(obj.color.trim())
          ? obj.color.trim()
          : '#6366f1',
      description: typeof obj.description === 'string' ? obj.description : '',
    });
  }
  return out;
}

export function normalizeProjectFromRemote(
  raw: unknown,
  fallbackWorkspaceId = 'ws-shared',
  options?: { preserveId?: boolean; preserveName?: boolean; preserveUpdatedAt?: boolean }
): Project | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const expanded = expandSharedProject(raw) ?? raw;
  const expandedObj =
    expanded && typeof expanded === 'object' && !Array.isArray(expanded)
      ? (expanded as Record<string, unknown>)
      : null;
  if (!expandedObj) return null;

  // Firebase RTDB strips empty arrays (`[]`) on write, so restore missing/object-keyed arrays safely
  const safeExpanded: Record<string, unknown> = {
    ...expandedObj,
    nodes: coerceFirebaseArray(expandedObj.nodes),
    edges: coerceFirebaseArray(expandedObj.edges),
  };

  const normalized = normalizeImportedProject(safeExpanded, fallbackWorkspaceId, remoteUid, {
    preserveName: options?.preserveName ?? true,
    preserveId: options?.preserveId ?? true,
    preserveUpdatedAt: options?.preserveUpdatedAt ?? true,
  });
  if (!normalized.ok) return null;
  const obj = raw as Record<string, unknown>;
  const wsId =
    typeof obj.workspaceId === 'string' && obj.workspaceId.trim()
      ? obj.workspaceId.trim()
      : fallbackWorkspaceId;
  return {
    ...normalized.project,
    workspaceId: wsId,
  };
}

export interface StoredShareEnvelope {
  token: string;
  projectId: string;
  shareLabel?: string;
  permissions: SharePermissions;
  passcodeHash?: string;
  expiresAt?: string;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
  accessCount?: number;
  project?: Project | null;
  encryptedProject?: EncryptedPasscodePayload | null;
}

export function normalizePermissionsForStorage(perms: SharePermissions): SharePermissions {
  const sanitized = sanitizePermissions(perms);
  return {
    ...sanitized,
    defaultView: clampDefaultView(sanitized.allowedViews, sanitized.defaultView),
    allowLiveWriteBack:
      typeof perms.allowLiveWriteBack === 'boolean'
        ? perms.allowLiveWriteBack
        : sanitized.allowLiveWriteBack,
  };
}

export function buildPointerForProvider(
  provider: Exclude<StorageProviderType, 'local'>,
  params: { url?: string; key?: string; fid?: string; token: string }
) {
  if (provider === 'supabase') {
    return {
      v: 1 as const,
      p: 'supabase' as const,
      url: (params.url ?? '').replace(/\/+$/, ''),
      key: params.key ?? '',
      t: params.token,
    };
  }
  if (provider === 'firebase') {
    return {
      v: 1 as const,
      p: 'firebase' as const,
      url: (params.url ?? '').replace(/\/+$/, ''),
      t: params.token,
    };
  }
  if (provider === 'gdrive') {
    return {
      v: 1 as const,
      p: 'gdrive' as const,
      fid: params.fid ?? '',
      ...(params.key ? { key: params.key } : {}),
      t: params.token,
    };
  }
  return {
    v: 1 as const,
    p: 'custom_api' as const,
    url: (params.url ?? '').replace(/\/+$/, ''),
    t: params.token,
  };
}

export function isExpiredIso(expiresAt?: string | null): boolean {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  return Number.isFinite(ts) && Date.now() > ts;
}

export async function evaluateEnvelopeForVisitor(
  envelope: StoredShareEnvelope,
  pointer: CloudShareRecord['pointer'],
  passcodeHash: string | undefined,
  supportsWriteBack: boolean,
  rawPasscode?: string
): Promise<OpenLiveShareResult> {
  const projectObj =
    envelope.project && typeof envelope.project === 'object'
      ? (envelope.project as unknown as Record<string, unknown>)
      : null;
  const projectName =
    projectObj && typeof projectObj.name === 'string' && projectObj.name.trim()
      ? projectObj.name.trim()
      : envelope.shareLabel;

  if (envelope.revoked) {
    return {
      ok: false,
      status: 'revoked',
      projectName,
      message: 'Access to this shared project has been revoked by the owner.',
    };
  }

  if (isExpiredIso(envelope.expiresAt)) {
    return {
      ok: false,
      status: 'expired',
      projectName,
      expiresAt: envelope.expiresAt,
      message: 'This live share link has expired.',
    };
  }

  if (envelope.passcodeHash) {
    if (!passcodeHash) {
      return {
        ok: false,
        status: 'passcode_required',
        projectName,
        message: 'Enter the passcode set by the owner to unlock this project.',
      };
    }
    if (!constantTimeEqualStrings(envelope.passcodeHash, passcodeHash)) {
      return {
        ok: false,
        status: 'invalid_passcode',
        projectName,
        message: 'Incorrect passcode. Please check and try again.',
      };
    }
  }

  let rawProjectCandidate: unknown = envelope.project;
  if (!rawProjectCandidate && envelope.encryptedProject) {
    if (!rawPasscode?.trim()) {
      return {
        ok: false,
        status: 'passcode_required',
        projectName,
        message: 'Enter the passcode set by the owner to decrypt this project.',
      };
    }
    rawProjectCandidate = await decryptPayloadWithPasscode<Project>(
      envelope.encryptedProject,
      rawPasscode
    );
    if (!rawProjectCandidate) {
      return {
        ok: false,
        status: 'invalid_passcode',
        projectName,
        message: 'Incorrect passcode or unable to decrypt shared project.',
      };
    }
  }

  const normalizedProject = normalizeProjectFromRemote(rawProjectCandidate, 'ws-shared', {
    preserveId: true,
    preserveName: true,
    preserveUpdatedAt: true,
  });

  if (!normalizedProject) {
    return {
      ok: false,
      status: 'not_found',
      message: 'Shared project payload is missing or no longer available.',
    };
  }

  const permissions = sanitizePermissions(envelope.permissions);
  const meta: SharePayloadMeta = {
    version: 1,
    sharedAt: envelope.createdAt || new Date().toISOString(),
    ...(envelope.shareLabel ? { shareLabel: envelope.shareLabel } : {}),
    ...(envelope.expiresAt ? { expiresAt: envelope.expiresAt } : {}),
  };

  return {
    ok: true,
    project: normalizedProject,
    permissions,
    meta,
    pointer,
    revoked: false,
    expired: false,
    supportsWriteBack: Boolean(supportsWriteBack && permissions.allowLiveWriteBack),
    updatedAt: envelope.updatedAt || normalizedProject.updatedAt,
  };
}

export function canPermissionsWriteBack(permissions: SharePermissions): boolean {
  return Boolean(
    permissions.allowLiveWriteBack &&
      (permissions.allowEditCards ||
        permissions.allowInteractiveCheck ||
        permissions.allowDragAndDrop)
  );
}
