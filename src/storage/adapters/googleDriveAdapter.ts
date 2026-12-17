import type {
  CloudShareRecord,
  ConnectionTestResult,
  CreateCloudShareInput,
  LiveSharePointer,
  OpenLiveShareResult,
  SaveSharedProjectResult,
  StorageConfig,
  StorageProviderAdapter,
  UpdateCloudShareInput,
} from '../../types/storage';
import type { Project } from '../../types/workflow';
import { generateSecureToken } from '../../utils/crypto';
import { sanitizePermissions } from '../../utils/shareLink';
import {
  buildPointerForProvider,
  evaluateEnvelopeForVisitor,
  normalizePermissionsForStorage,
  normalizeProjectFromRemote,
  type StoredShareEnvelope,
} from './sharedHelpers';

interface GoogleGsiWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (cfg: {
          client_id: string;
          scope: string;
          callback: (resp: {
            access_token?: string;
            expires_in?: number;
            error?: string;
            error_description?: string;
          }) => void;
          error_callback?: (err: { type?: string; message?: string }) => void;
        }) => {
          requestAccessToken: (opts?: { prompt?: string }) => void;
        };
      };
    };
  };
}

interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
  appProperties?: Record<string, string>;
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ROOT_FOLDER_PROP_KEY = 'mizworkKind';
const ROOT_FOLDER_PROP_VAL = 'rootFolder';

let gsiScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment.'));
  }
  const win = window as GoogleGsiWindow;
  if (win.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-mizwork-gsi="true"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gsiScriptPromise = null;
          reject(new Error('Failed to load Google Identity script. Check your network.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.mizworkGsi = 'true';
    script.onload = () => resolve();
    script.onerror = () => {
      gsiScriptPromise = null;
      reject(
        new Error('Could not load Google Sign-In script (blocked or offline).')
      );
    };
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

export async function requestGoogleDriveOAuthToken(
  clientId: string
): Promise<{ accessToken: string; expiresAt: string; userEmail?: string }> {
  const trimmedId = clientId.trim();
  if (!trimmedId) {
    throw new Error('Enter your Google OAuth Web Client ID first.');
  }

  await loadGoogleIdentityScript();
  const win = window as GoogleGsiWindow;
  const oauth2 = win.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity OAuth client did not initialize.');
  }

  const tokenResp = await new Promise<{ accessToken: string; expiresAt: string }>(
    (resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: trimmedId,
        scope: DRIVE_SCOPE,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(
              new Error(
                resp.error_description || resp.error || 'Google OAuth sign-in cancelled.'
              )
            );
            return;
          }
          const expiresSec = typeof resp.expires_in === 'number' ? resp.expires_in : 3500;
          resolve({
            accessToken: resp.access_token,
            expiresAt: new Date(Date.now() + expiresSec * 1000).toISOString(),
          });
        },
        error_callback: (err) => {
          reject(new Error(err.message || err.type || 'Google OAuth popup failed.'));
        },
      });
      client.requestAccessToken({ prompt: 'consent' });
    }
  );

  let userEmail: string | undefined;
  try {
    const aboutRes = await fetch(`${DRIVE_API_BASE}/about?fields=user(emailAddress)`, {
      headers: { Authorization: `Bearer ${tokenResp.accessToken}` },
    });
    if (aboutRes.ok) {
      const aboutData = (await aboutRes.json()) as { user?: { emailAddress?: string } };
      if (aboutData.user?.emailAddress) {
        userEmail = aboutData.user.emailAddress;
      }
    }
  } catch {
    // Email lookup is optional metadata
  }

  return {
    accessToken: tokenResp.accessToken,
    expiresAt: tokenResp.expiresAt,
    userEmail,
  };
}

function getDriveAccessToken(config: StorageConfig): string {
  const token = config.gdrive.accessToken?.trim();
  if (!token) {
    throw new Error('Google Drive is not signed in. Click "Sign in with Google" in Storage Settings.');
  }
  const exp = config.gdrive.tokenExpiresAt ? Date.parse(config.gdrive.tokenExpiresAt) : NaN;
  if (Number.isFinite(exp) && Date.now() > exp - 15_000) {
    throw new Error('Google Drive OAuth token expired. Re-authenticate in Storage Settings.');
  }
  return token;
}

async function driveJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = text;
    }
  }
  if (!res.ok) {
    const errObj =
      typeof parsed === 'object' && parsed !== null
        ? ((parsed as Record<string, unknown>).error as Record<string, unknown> | undefined)
        : undefined;
    const msg =
      (typeof errObj?.message === 'string' && errObj.message) ||
      `Google Drive API error (HTTP ${res.status})`;
    throw new Error(msg);
  }
  return parsed as T;
}

async function ensureMizWorkFolder(config: StorageConfig, accessToken: string): Promise<string> {
  const cachedId = config.gdrive.folderId?.trim();
  if (cachedId) {
    try {
      const check = await driveJson<{ id: string; trashed?: boolean }>(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(cachedId)}?fields=id,trashed`,
        accessToken
      );
      if (check.id && !check.trashed) return check.id;
    } catch {
      // Cached folder missing or inaccessible — search/recreate below
    }
  }

  const q = `mimeType='application/vnd.google-apps.folder' and appProperties has { key='${ROOT_FOLDER_PROP_KEY}' and value='${ROOT_FOLDER_PROP_VAL}' } and trashed=false`;
  const list = await driveJson<{ files?: DriveFileMeta[] }>(
    `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`,
    accessToken
  );
  if (list.files && list.files.length > 0) {
    return list.files[0].id;
  }

  const created = await driveJson<{ id: string }>(
    `${DRIVE_API_BASE}/files?fields=id`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'MizWork Projects',
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: { [ROOT_FOLDER_PROP_KEY]: ROOT_FOLDER_PROP_VAL },
      }),
    }
  );
  return created.id;
}

async function listFolderFiles(folderId: string, accessToken: string): Promise<DriveFileMeta[]> {
  const q = `'${folderId}' in parents and trashed=false`;
  const res = await driveJson<{ files?: DriveFileMeta[] }>(
    `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
      q
    )}&fields=files(id,name,modifiedTime,appProperties)&pageSize=100`,
    accessToken
  );
  return res.files ?? [];
}

async function downloadDriveFileJson<T>(fileId: string, accessToken: string): Promise<T> {
  return driveJson<T>(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
}

async function uploadMultipartJson(
  accessToken: string,
  metadata: Record<string, unknown>,
  content: unknown,
  existingFileId?: string
): Promise<DriveFileMeta> {
  const boundary = `mizwork_boundary_${Date.now().toString(36)}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(content)}\r\n` +
    `--${boundary}--`;

  const url = existingFileId
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(
        existingFileId
      )}?uploadType=multipart&fields=id,name,modifiedTime,appProperties`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,modifiedTime,appProperties`;

  return driveJson<DriveFileMeta>(url, accessToken, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
}

async function grantAnyoneReadPermission(fileId: string, accessToken: string): Promise<void> {
  await driveJson(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/permissions?fields=id`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    }
  );
}

async function revokeAnyoneReadPermissions(fileId: string, accessToken: string): Promise<void> {
  const list = await driveJson<{
    permissions?: Array<{ id: string; type?: string; role?: string }>;
  }>(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/permissions?fields=permissions(id,type,role)`,
    accessToken
  );

  for (const perm of list.permissions ?? []) {
    if (perm.type === 'anyone' && perm.id) {
      await fetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(
          perm.id
        )}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
    }
  }
}

function envelopeToCloudShare(
  env: StoredShareEnvelope,
  fileId: string,
  apiKey?: string
): CloudShareRecord {
  return {
    token: env.token,
    projectId: env.projectId,
    provider: 'gdrive',
    shareLabel: env.shareLabel,
    permissions: sanitizePermissions(env.permissions),
    hasPasscode: Boolean(env.passcodeHash),
    expiresAt: env.expiresAt,
    revoked: Boolean(env.revoked),
    createdAt: env.createdAt,
    updatedAt: env.updatedAt,
    accessCount: env.accessCount ?? 0,
    pointer: buildPointerForProvider('gdrive', {
      fid: fileId,
      ...(apiKey?.trim() ? { key: apiKey.trim() } : {}),
      token: env.token,
    }),
  };
}

export const googleDriveAdapter: StorageProviderAdapter = {
  provider: 'gdrive',
  supportsLiveWriteBack: false,

  async testConnection(config: StorageConfig): Promise<ConnectionTestResult> {
    try {
      const accessToken = getDriveAccessToken(config);
      const folderId = await ensureMizWorkFolder(config, accessToken);
      return {
        ok: true,
        message: 'Connected to Google Drive ("MizWork Projects" folder ready).',
        details: `Folder ID: ${folderId}`,
      };
    } catch (err) {
      return {
        ok: false,
        needsSchemaSetup: !config.gdrive.clientId.trim(),
        message: err instanceof Error ? err.message : 'Google Drive connection failed.',
      };
    }
  },

  async listProjects(config: StorageConfig): Promise<Project[]> {
    const accessToken = getDriveAccessToken(config);
    const folderId = await ensureMizWorkFolder(config, accessToken);
    const files = await listFolderFiles(folderId, accessToken);
    const projectFiles = files.filter((f) => f.appProperties?.mizworkKind === 'project');

    const loaded = await Promise.all(
      projectFiles.map(async (file) => {
        try {
          const raw = await downloadDriveFileJson<unknown>(file.id, accessToken);
          return normalizeProjectFromRemote(raw, 'ws-1', {
            preserveId: true,
            preserveName: true,
            preserveUpdatedAt: true,
          });
        } catch {
          return null;
        }
      })
    );

    return loaded
      .filter((p): p is Project => p !== null)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  },

  async saveProject(config: StorageConfig, project: Project): Promise<void> {
    const accessToken = getDriveAccessToken(config);
    const folderId = await ensureMizWorkFolder(config, accessToken);
    const files = await listFolderFiles(folderId, accessToken);
    const existing = files.find(
      (f) =>
        f.appProperties?.mizworkKind === 'project' &&
        f.appProperties?.mizworkProjectId === project.id
    );

    const safeName = project.name.replace(/[/\\?%*:|"<>]/g, '-').slice(0, 60) || 'Project';
    const stamped: Project = {
      ...project,
      updatedAt: project.updatedAt || new Date().toISOString(),
    };

    const metadata: Record<string, unknown> = {
      name: `${safeName} (${project.id}).mizwork.json`,
      appProperties: {
        mizworkKind: 'project',
        mizworkProjectId: project.id,
      },
      ...(!existing ? { parents: [folderId] } : {}),
    };

    await uploadMultipartJson(accessToken, metadata, stamped, existing?.id);

    // Sync active shares for this project stored in Drive
    const shareFiles = files.filter(
      (f) =>
        f.appProperties?.mizworkKind === 'share' &&
        f.appProperties?.mizworkProjectId === project.id
    );
    await Promise.allSettled(
      shareFiles.map(async (file) => {
        const env = await downloadDriveFileJson<StoredShareEnvelope>(file.id, accessToken);
        if (!env || env.revoked) return;
        const updatedEnv: StoredShareEnvelope = {
          ...env,
          updatedAt: new Date().toISOString(),
          project: stamped,
        };
        await uploadMultipartJson(
          accessToken,
          { name: file.name, appProperties: file.appProperties },
          updatedEnv,
          file.id
        );
      })
    );
  },

  async deleteProject(config: StorageConfig, projectId: string): Promise<void> {
    const accessToken = getDriveAccessToken(config);
    const folderId = await ensureMizWorkFolder(config, accessToken);
    const files = await listFolderFiles(folderId, accessToken);
    const toDelete = files.filter((f) => f.appProperties?.mizworkProjectId === projectId);
    await Promise.allSettled(
      toDelete.map((f) =>
        fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(f.id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
        })
      )
    );
  },

  async createShare(config: StorageConfig, input: CreateCloudShareInput): Promise<CloudShareRecord> {
    const accessToken = getDriveAccessToken(config);
    const folderId = await ensureMizWorkFolder(config, accessToken);
    await this.saveProject(config, input.project);

    const token = generateSecureToken(18);
    const now = new Date().toISOString();
    const perms: StoredShareEnvelope['permissions'] = {
      ...normalizePermissionsForStorage(input.permissions),
      allowLiveWriteBack: false,
    };

    const envelope: StoredShareEnvelope = {
      token,
      projectId: input.project.id,
      ...(input.shareLabel?.trim() ? { shareLabel: input.shareLabel.trim() } : {}),
      permissions: perms,
      ...(input.passcodeHash ? { passcodeHash: input.passcodeHash } : {}),
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      revoked: false,
      createdAt: now,
      updatedAt: now,
      accessCount: 0,
      project: input.project,
    };

    const uploaded = await uploadMultipartJson(
      accessToken,
      {
        name: `mizwork-share-${token}.json`,
        parents: [folderId],
        appProperties: {
          mizworkKind: 'share',
          mizworkProjectId: input.project.id,
          mizworkShareToken: token,
        },
      },
      envelope
    );

    await grantAnyoneReadPermission(uploaded.id, accessToken);
    return envelopeToCloudShare(envelope, uploaded.id, config.gdrive.apiKey);
  },

  async listShares(config: StorageConfig, projectId: string): Promise<CloudShareRecord[]> {
    const accessToken = getDriveAccessToken(config);
    const folderId = await ensureMizWorkFolder(config, accessToken);
    const files = await listFolderFiles(folderId, accessToken);
    const shareFiles = files.filter(
      (f) =>
        f.appProperties?.mizworkKind === 'share' &&
        f.appProperties?.mizworkProjectId === projectId
    );

    const records = await Promise.all(
      shareFiles.map(async (f) => {
        try {
          const env = await downloadDriveFileJson<StoredShareEnvelope>(f.id, accessToken);
          return envelopeToCloudShare(env, f.id, config.gdrive.apiKey);
        } catch {
          return null;
        }
      })
    );

    return records
      .filter((r): r is CloudShareRecord => r !== null)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  async updateShare(config: StorageConfig, input: UpdateCloudShareInput): Promise<CloudShareRecord> {
    const accessToken = getDriveAccessToken(config);
    const folderId = await ensureMizWorkFolder(config, accessToken);
    const files = await listFolderFiles(folderId, accessToken);
    const shareFile = files.find(
      (f) =>
        f.appProperties?.mizworkKind === 'share' &&
        f.appProperties?.mizworkShareToken === input.token
    );
    if (!shareFile) {
      throw new Error('Google Drive share file was not found.');
    }

    const existing = await downloadDriveFileJson<StoredShareEnvelope>(shareFile.id, accessToken);
    const now = new Date().toISOString();
    const nextRevoked = input.revoked !== undefined ? input.revoked : existing.revoked;

    let projectPayload = input.projectSnapshot ?? existing.project ?? null;
    if (!nextRevoked && !projectPayload) {
      const projFile = files.find(
        (f) =>
          f.appProperties?.mizworkKind === 'project' &&
          f.appProperties?.mizworkProjectId === existing.projectId
      );
      if (projFile) {
        projectPayload = await downloadDriveFileJson<Project>(projFile.id, accessToken);
      }
    }

    const nextPerms: StoredShareEnvelope['permissions'] =
      input.permissions !== undefined
        ? { ...normalizePermissionsForStorage(input.permissions), allowLiveWriteBack: false }
        : { ...sanitizePermissions(existing.permissions), allowLiveWriteBack: false };

    const nextEnvelope: StoredShareEnvelope = {
      token: existing.token,
      projectId: existing.projectId,
      shareLabel:
        input.shareLabel !== undefined ? input.shareLabel.trim() || undefined : existing.shareLabel,
      permissions: nextPerms,
      passcodeHash: input.clearPasscode
        ? undefined
        : input.passcodeHash || existing.passcodeHash,
      expiresAt: input.clearExpiry
        ? undefined
        : input.expiresAt !== undefined
        ? input.expiresAt || undefined
        : existing.expiresAt,
      revoked: nextRevoked,
      createdAt: existing.createdAt,
      updatedAt: now,
      accessCount: existing.accessCount ?? 0,
      project: nextRevoked ? null : projectPayload,
    };

    await uploadMultipartJson(
      accessToken,
      { name: shareFile.name, appProperties: shareFile.appProperties },
      nextEnvelope,
      shareFile.id
    );

    if (nextRevoked) {
      await revokeAnyoneReadPermissions(shareFile.id, accessToken);
    } else {
      await grantAnyoneReadPermission(shareFile.id, accessToken);
    }

    return envelopeToCloudShare(nextEnvelope, shareFile.id, config.gdrive.apiKey);
  },

  async deleteShare(config: StorageConfig, token: string): Promise<void> {
    const accessToken = getDriveAccessToken(config);
    const folderId = await ensureMizWorkFolder(config, accessToken);
    const files = await listFolderFiles(folderId, accessToken);
    const shareFile = files.find(
      (f) =>
        f.appProperties?.mizworkKind === 'share' &&
        f.appProperties?.mizworkShareToken === token
    );
    if (!shareFile) return;

    await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(shareFile.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  },

  async openShare(pointer: LiveSharePointer, passcodeHash?: string): Promise<OpenLiveShareResult> {
    if (pointer.p !== 'gdrive') {
      return { ok: false, status: 'error', message: 'Invalid Google Drive live share pointer.' };
    }

    try {
      const qs = pointer.key ? `&key=${encodeURIComponent(pointer.key)}` : '';
      const res = await fetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(pointer.fid)}?alt=media${qs}`
      );
      const rawText = await res.text();

      if (!res.ok) {
        if (
          res.status === 403 &&
          !pointer.key &&
          rawText.toLowerCase().includes('unregistered callers')
        ) {
          return {
            ok: false,
            status: 'error',
            message:
              'Google Drive requires a public Drive API Key on the owner setup so visitors can load shared Drive files anonymously.',
          };
        }
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          return {
            ok: false,
            status: 'revoked',
            message:
              'Access to this Google Drive share has been revoked or deleted by the owner.',
          };
        }
        return {
          ok: false,
          status: 'error',
          message: `Google Drive returned HTTP ${res.status}.`,
        };
      }

      const envelope = JSON.parse(rawText) as StoredShareEnvelope;
      return evaluateEnvelopeForVisitor(envelope, pointer, passcodeHash, false);
    } catch (err) {
      return {
        ok: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Failed to load Google Drive share.',
      };
    }
  },

  async saveSharedProject(): Promise<SaveSharedProjectResult> {
    return {
      ok: false,
      status: 'forbidden',
      message:
        'Google Drive shares are view/review links. Connect Supabase, Firebase, or a Custom API for two-way live write-back.',
    };
  },
};
