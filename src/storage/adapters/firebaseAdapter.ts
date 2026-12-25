import type {
  CloudShareRecord,
  ConnectionTestResult,
  CreateCloudShareInput,
  DeviceSessionRecord,
  LiveSharePointer,
  OpenLiveShareResult,
  SaveSharedProjectResult,
  StorageConfig,
  StorageProviderAdapter,
  UpdateCloudShareInput,
} from '../../types/storage';
import type { Project, Workspace } from '../../types/workflow';
import { encryptPayloadWithPasscode, generateSecureToken, sha256Hex } from '../../utils/crypto';
import { sanitizePermissions } from '../../utils/shareLink';
import {
  buildPointerForProvider,
  canPermissionsWriteBack,
  evaluateEnvelopeForVisitor,
  normalizeBaseUrl,
  normalizePermissionsForStorage,
  normalizeProjectFromRemote,
  normalizeWorkspacesFromRemote,
  type StoredShareEnvelope,
} from './sharedHelpers';

interface FirebaseIndexRecord {
  token: string;
  projectId: string;
  shareLabel?: string;
  permissions: StoredShareEnvelope['permissions'];
  hasPasscode: boolean;
  passcodeHash?: string;
  expiresAt?: string;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
  accessCount?: number;
}

function buildRtdbUrl(baseUrl: string, path: string, authToken?: string): string {
  const cleanBase = normalizeBaseUrl(baseUrl, 'Firebase Database URL');
  const cleanPath = path.replace(/^\/+/, '').replace(/\.json$/, '');
  const qs = authToken?.trim() ? `?auth=${encodeURIComponent(authToken.trim())}` : '';
  return `${cleanBase}/${cleanPath}.json${qs}`;
}

async function rtdbRequest<T>(
  method: 'GET' | 'PUT' | 'PATCH' | 'DELETE',
  baseUrl: string,
  path: string,
  body?: unknown,
  authToken?: string
): Promise<{ status: number; ok: boolean; data: T | null; errorMessage?: string }> {
  const url = buildRtdbUrl(baseUrl, path, authToken);
  const res = await fetch(url, {
    method,
    cache: 'no-store',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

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
      typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    const errorMessage =
      (typeof errObj.error === 'string' && errObj.error) ||
      `Firebase RTDB HTTP ${res.status}`;
    return { status: res.status, ok: false, data: null, errorMessage };
  }

  return { status: res.status, ok: true, data: parsed as T | null };
}

export async function getFirebaseShareLiveFeedKey(token: string): Promise<string> {
  return sha256Hex(`mizwork-live-feed-v1:${token.trim()}`);
}

export function getFirebaseLiveFeedDataPath(token: string): string {
  return `mizwork/liveFeeds/${encodeURIComponent(token.trim())}/data`;
}

async function getFirebaseOwnerContext(config: StorageConfig) {
  const url = normalizeBaseUrl(config.firebase.databaseUrl, 'Firebase Database URL');
  const ownerSecret = config.firebase.ownerSecret.trim();
  if (!ownerSecret) {
    throw new Error('Firebase Owner Secret is required to isolate your workspace.');
  }
  const ownerHash = await sha256Hex(ownerSecret);
  const authToken = config.firebase.authToken?.trim() || undefined;
  return { url, ownerHash, authToken };
}

function indexToCloudShare(rec: FirebaseIndexRecord, url: string): CloudShareRecord {
  return {
    token: rec.token,
    projectId: rec.projectId,
    provider: 'firebase',
    shareLabel: rec.shareLabel,
    permissions: sanitizePermissions(rec.permissions),
    hasPasscode: Boolean(rec.hasPasscode || rec.passcodeHash),
    expiresAt: rec.expiresAt,
    revoked: Boolean(rec.revoked),
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    accessCount: rec.accessCount ?? 0,
    pointer: buildPointerForProvider('firebase', { url, token: rec.token }),
  };
}

export const firebaseAdapter: StorageProviderAdapter = {
  provider: 'firebase',
  supportsLiveWriteBack: true,

  async testConnection(config: StorageConfig): Promise<ConnectionTestResult> {
    try {
      const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
      const pingPath = `mizwork/owners/${ownerHash}/_ping`;
      const probe = await rtdbRequest<{ ts?: number }>(
        'PUT',
        url,
        pingPath,
        { ts: Date.now() },
        authToken
      );

      if (!probe.ok) {
        if (probe.status === 401 || probe.status === 403) {
          return {
            ok: false,
            needsSchemaSetup: true,
            message:
              'Firebase RTDB denied access. Apply the MizWork Security Rules in your Firebase Console or provide an Auth Token.',
            details: probe.errorMessage,
          };
        }
        return {
          ok: false,
          message: probe.errorMessage || 'Could not reach Firebase Realtime Database.',
        };
      }

      return {
        ok: true,
        message: 'Connected to your Firebase Realtime Database.',
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Firebase connection failed.',
      };
    }
  },

  async listProjects(config: StorageConfig): Promise<Project[]> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const [res, allShareIndexesRes] = await Promise.all([
      rtdbRequest<Record<string, unknown>>(
        'GET',
        url,
        `mizwork/owners/${ownerHash}/projects`,
        undefined,
        authToken
      ),
      rtdbRequest<Record<string, Record<string, FirebaseIndexRecord>>>(
        'GET',
        url,
        `mizwork/owners/${ownerHash}/shareIndex`,
        undefined,
        authToken
      ).catch(() => ({ status: 0, ok: false, data: null as Record<string, Record<string, FirebaseIndexRecord>> | null })),
    ]);

    if (!res.ok) {
      throw new Error(res.errorMessage || 'Failed to read projects from Firebase.');
    }
    if (!res.data || typeof res.data !== 'object') return [];

    const allShareIndexes =
      allShareIndexesRes.ok && allShareIndexesRes.data && typeof allShareIndexesRes.data === 'object'
        ? allShareIndexesRes.data
        : {};

    const normalizedProjects = Object.values(res.data)
      .map((rawProj) =>
        normalizeProjectFromRemote(rawProj, 'ws-1', {
          preserveId: true,
          preserveName: true,
          preserveUpdatedAt: true,
        })
      )
      .filter((p): p is Project => p !== null);

    // Reconcile newer collaborator write-back edits in parallel (only for projects with active write-back shares)
    const reconciled = await Promise.all(
      normalizedProjects.map(async (initialProj) => {
        const idxMap = allShareIndexes[initialProj.id];
        if (!idxMap || typeof idxMap !== 'object') return initialProj;

        const writableShares = Object.values(idxMap).filter(
          (rec) => rec && !rec.revoked && canPermissionsWriteBack(sanitizePermissions(rec.permissions))
        );
        if (writableShares.length === 0) return initialProj;

        let newestUpdatedMs = Date.parse(initialProj.updatedAt) || 0;
        let newestProject = initialProj;

        const shareResults = await Promise.all(
          writableShares.map((rec) =>
            rtdbRequest<StoredShareEnvelope>(
              'GET',
              url,
              `mizwork/shares/${rec.token}`,
              undefined,
              authToken
            ).catch(() => ({ status: 0, ok: false, data: null as StoredShareEnvelope | null }))
          )
        );

        for (const shareRes of shareResults) {
          if (shareRes.ok && shareRes.data?.project) {
            const candidate = normalizeProjectFromRemote(
              shareRes.data.project,
              initialProj.workspaceId,
              {
                preserveId: true,
                preserveName: true,
                preserveUpdatedAt: true,
              }
            );
            const candMs = candidate ? Date.parse(candidate.updatedAt) || 0 : 0;
            if (candidate && candMs > newestUpdatedMs) {
              newestUpdatedMs = candMs;
              newestProject = candidate;
            }
          }
        }

        if (newestProject !== initialProj) {
          await rtdbRequest(
            'PUT',
            url,
            `mizwork/owners/${ownerHash}/projects/${newestProject.id}`,
            newestProject,
            authToken
          );
        }

        return newestProject;
      })
    );

    return reconciled.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  },

  async listWorkspaces(config: StorageConfig): Promise<Workspace[]> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const res = await rtdbRequest<unknown>(
      'GET',
      url,
      `mizwork/owners/${ownerHash}/workspaces`,
      undefined,
      authToken
    );
    if (!res.ok || !res.data) return [];
    return normalizeWorkspacesFromRemote(res.data);
  },

  async saveWorkspaces(config: StorageConfig, workspaces: Workspace[]): Promise<void> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const keyed: Record<string, Workspace> = {};
    for (const ws of workspaces) {
      if (ws.id) keyed[ws.id] = ws;
    }
    const res = await rtdbRequest(
      'PUT',
      url,
      `mizwork/owners/${ownerHash}/workspaces`,
      keyed,
      authToken
    );
    if (!res.ok) {
      throw new Error(res.errorMessage || 'Failed to save workspaces to Firebase.');
    }
  },

  async listDevices(config: StorageConfig): Promise<DeviceSessionRecord[]> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const res = await rtdbRequest<Record<string, DeviceSessionRecord>>(
      'GET',
      url,
      `mizwork/owners/${ownerHash}/devices`,
      undefined,
      authToken
    );
    if (!res.ok || !res.data || typeof res.data !== 'object') return [];
    return Object.values(res.data)
      .filter((d): d is DeviceSessionRecord => Boolean(d && typeof d.deviceId === 'string'))
      .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
  },

  async upsertDevice(config: StorageConfig, device: DeviceSessionRecord): Promise<void> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    await rtdbRequest(
      'PUT',
      url,
      `mizwork/owners/${ownerHash}/devices/${encodeURIComponent(device.deviceId)}`,
      device,
      authToken
    );
  },

  async revokeDevice(config: StorageConfig, deviceId: string): Promise<void> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    await rtdbRequest(
      'PATCH',
      url,
      `mizwork/owners/${ownerHash}/devices/${encodeURIComponent(deviceId)}`,
      { revoked: true, lastSeenAt: new Date().toISOString() },
      authToken
    );
  },

  async saveProject(config: StorageConfig, project: Project): Promise<void> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const stamped: Project = {
      ...project,
      updatedAt: project.updatedAt || new Date().toISOString(),
    };
    const putRes = await rtdbRequest(
      'PUT',
      url,
      `mizwork/owners/${ownerHash}/projects/${project.id}`,
      stamped,
      authToken
    );
    if (!putRes.ok) {
      throw new Error(putRes.errorMessage || 'Failed to save project to Firebase.');
    }

    // Push updated project snapshot to any active shares of this project (including View-Only shares)
    const idxRes = await rtdbRequest<Record<string, FirebaseIndexRecord>>(
      'GET',
      url,
      `mizwork/owners/${ownerHash}/shareIndex/${project.id}`,
      undefined,
      authToken
    );
    if (idxRes.ok && idxRes.data) {
      const nowIso = new Date().toISOString();
      await Promise.allSettled(
        Object.values(idxRes.data)
          .filter((rec) => !rec.revoked && !rec.hasPasscode)
          .map(async (rec) => {
            await Promise.allSettled([
              // Write to owner-pinned read-only live feed (visitors can read /data, never write /_proof or View-Only /data)
              rtdbRequest(
                'PUT',
                url,
                `mizwork/liveFeeds/${encodeURIComponent(rec.token)}`,
                {
                  _proof: ownerHash,
                  data: { project: stamped, updatedAt: stamped.updatedAt || nowIso },
                },
                authToken
              ),
              // Also update the share envelope directly when permitted (authToken or write-back enabled)
              rtdbRequest(
                'PUT',
                url,
                `mizwork/shares/${rec.token}/project`,
                stamped,
                authToken
              ),
            ]);
          })
      );
    }
  },

  async deleteProject(config: StorageConfig, projectId: string): Promise<void> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const idxRes = await rtdbRequest<Record<string, FirebaseIndexRecord>>(
      'GET',
      url,
      `mizwork/owners/${ownerHash}/shareIndex/${projectId}`,
      undefined,
      authToken
    );
    if (idxRes.ok && idxRes.data) {
      await Promise.allSettled(
        Object.keys(idxRes.data).map(async (token) => {
          const feedKey = await getFirebaseShareLiveFeedKey(token);
          await Promise.allSettled([
            rtdbRequest('DELETE', url, `mizwork/shares/${token}`, undefined, authToken),
            rtdbRequest(
              'PUT',
              url,
              `mizwork/liveFeeds/${encodeURIComponent(token)}`,
              { _proof: ownerHash, data: null },
              authToken
            ),
            rtdbRequest('DELETE', url, `mizwork/liveFeeds/${encodeURIComponent(token)}`, undefined, authToken),
            rtdbRequest('DELETE', url, `mizwork/owners/${feedKey}`, undefined, authToken),
          ]);
        })
      );
    }
    await rtdbRequest(
      'DELETE',
      url,
      `mizwork/owners/${ownerHash}/shareIndex/${projectId}`,
      undefined,
      authToken
    );
    const delRes = await rtdbRequest(
      'DELETE',
      url,
      `mizwork/owners/${ownerHash}/projects/${projectId}`,
      undefined,
      authToken
    );
    if (!delRes.ok) {
      throw new Error(delRes.errorMessage || 'Failed to delete project from Firebase.');
    }
  },

  async createShare(config: StorageConfig, input: CreateCloudShareInput): Promise<CloudShareRecord> {
    await this.saveProject(config, input.project);
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const token = generateSecureToken(18);
    const now = new Date().toISOString();
    const perms = normalizePermissionsForStorage(input.permissions);

    const encryptedProject = input.rawPasscode?.trim()
      ? await encryptPayloadWithPasscode(input.project, input.rawPasscode)
      : null;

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
      ...(encryptedProject ? { project: null, encryptedProject } : { project: input.project }),
    };

    const sharePut = await rtdbRequest('PUT', url, `mizwork/shares/${token}`, envelope, authToken);
    if (!sharePut.ok) {
      throw new Error(sharePut.errorMessage || 'Failed to publish Firebase live share.');
    }

    if (!encryptedProject) {
      await rtdbRequest(
        'PUT',
        url,
        `mizwork/liveFeeds/${encodeURIComponent(token)}`,
        {
          _proof: ownerHash,
          data: { project: input.project, updatedAt: input.project.updatedAt || now },
        },
        authToken
      );
    }

    const indexRecord: FirebaseIndexRecord = {
      token,
      projectId: input.project.id,
      ...(envelope.shareLabel ? { shareLabel: envelope.shareLabel } : {}),
      permissions: perms,
      hasPasscode: Boolean(input.passcodeHash),
      ...(input.passcodeHash ? { passcodeHash: input.passcodeHash } : {}),
      ...(envelope.expiresAt ? { expiresAt: envelope.expiresAt } : {}),
      revoked: false,
      createdAt: now,
      updatedAt: now,
      accessCount: 0,
    };

    await rtdbRequest(
      'PUT',
      url,
      `mizwork/owners/${ownerHash}/shareIndex/${input.project.id}/${token}`,
      indexRecord,
      authToken
    );

    return indexToCloudShare(indexRecord, url);
  },

  async listShares(config: StorageConfig, projectId: string): Promise<CloudShareRecord[]> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const idxRes = await rtdbRequest<Record<string, FirebaseIndexRecord>>(
      'GET',
      url,
      `mizwork/owners/${ownerHash}/shareIndex/${projectId}`,
      undefined,
      authToken
    );
    if (!idxRes.ok) {
      throw new Error(idxRes.errorMessage || 'Failed to list Firebase shares.');
    }
    if (!idxRes.data) return [];

    return Object.values(idxRes.data)
      .map((rec) => indexToCloudShare(rec, url))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  async updateShare(config: StorageConfig, input: UpdateCloudShareInput): Promise<CloudShareRecord> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const indexPath = `mizwork/owners/${ownerHash}/shareIndex/${input.projectId}/${input.token}`;
    const idxRes = await rtdbRequest<FirebaseIndexRecord>(
      'GET',
      url,
      indexPath,
      undefined,
      authToken
    );
    if (!idxRes.ok || !idxRes.data) {
      throw new Error('Share link not found in Firebase share index.');
    }

    const existing = idxRes.data;
    const now = new Date().toISOString();
    const nextLabel =
      input.shareLabel !== undefined ? input.shareLabel.trim() || undefined : existing.shareLabel;
    const nextPerms =
      input.permissions !== undefined
        ? normalizePermissionsForStorage(input.permissions)
        : sanitizePermissions(existing.permissions);
    const nextPasscodeHash = input.clearPasscode
      ? undefined
      : input.passcodeHash || existing.passcodeHash;
    const nextExpiresAt = input.clearExpiry
      ? undefined
      : input.expiresAt !== undefined
      ? input.expiresAt || undefined
      : existing.expiresAt;
    const nextRevoked = input.revoked !== undefined ? input.revoked : existing.revoked;

    let projectForShare = input.projectSnapshot ?? null;
    if (!nextRevoked && !projectForShare && (!nextPasscodeHash || input.rawPasscode?.trim())) {
      const projRes = await rtdbRequest<Project>(
        'GET',
        url,
        `mizwork/owners/${ownerHash}/projects/${input.projectId}`,
        undefined,
        authToken
      );
      if (projRes.ok && projRes.data) {
        projectForShare = projRes.data;
      }
    }

    let existingEncryptedProject: StoredShareEnvelope['encryptedProject'] = null;
    if (!nextRevoked && nextPasscodeHash && !input.rawPasscode?.trim()) {
      const curShareRes = await rtdbRequest<StoredShareEnvelope>(
        'GET',
        url,
        `mizwork/shares/${input.token}`,
        undefined,
        authToken
      );
      if (curShareRes.ok && curShareRes.data?.encryptedProject) {
        existingEncryptedProject = curShareRes.data.encryptedProject;
      }
    }

    let nextPlainProject: Project | null = null;
    let nextEncryptedProject: StoredShareEnvelope['encryptedProject'] = null;

    if (!nextRevoked) {
      if (nextPasscodeHash) {
        if (input.rawPasscode?.trim() && projectForShare) {
          nextEncryptedProject = await encryptPayloadWithPasscode(
            projectForShare,
            input.rawPasscode
          );
          if (!nextEncryptedProject) {
            throw new Error(
              'Passcode encryption requires HTTPS or localhost (Web Crypto API) so plaintext data is never exposed.'
            );
          }
          nextPlainProject = null;
        } else if (existingEncryptedProject) {
          nextEncryptedProject = existingEncryptedProject;
          nextPlainProject = null;
        } else {
          throw new Error(
            'Enter the share passcode again to keep this protected link encrypted.'
          );
        }
      } else {
        nextPlainProject = projectForShare;
        nextEncryptedProject = null;
      }
    }

    const sharePatch: Record<string, unknown> = {
      token: input.token,
      projectId: input.projectId,
      shareLabel: nextLabel ?? null,
      permissions: nextPerms,
      passcodeHash: nextPasscodeHash ?? null,
      expiresAt: nextExpiresAt ?? null,
      revoked: nextRevoked,
      createdAt: existing.createdAt,
      updatedAt: now,
      project: nextPlainProject,
      encryptedProject: nextEncryptedProject,
    };

    const shareRes = await rtdbRequest(
      'PATCH',
      url,
      `mizwork/shares/${input.token}`,
      sharePatch,
      authToken
    );

    if (!shareRes.ok) {
      if (shareRes.status === 401 || shareRes.status === 403) {
        throw new Error(
          'Firebase Security Rules blocked modifying a revoked share without an Auth Token. Add your Firebase Auth / Database Secret in Storage Settings to restore revoked links.'
        );
      }
      throw new Error(shareRes.errorMessage || 'Failed to update Firebase share.');
    }

    const updatedIndex: FirebaseIndexRecord = {
      token: input.token,
      projectId: input.projectId,
      ...(nextLabel ? { shareLabel: nextLabel } : {}),
      permissions: nextPerms,
      hasPasscode: Boolean(nextPasscodeHash),
      ...(nextPasscodeHash ? { passcodeHash: nextPasscodeHash } : {}),
      ...(nextExpiresAt ? { expiresAt: nextExpiresAt } : {}),
      revoked: nextRevoked,
      createdAt: existing.createdAt,
      updatedAt: now,
      accessCount: existing.accessCount ?? 0,
    };

    await rtdbRequest('PUT', url, indexPath, updatedIndex, authToken);

    const feedKey = await getFirebaseShareLiveFeedKey(input.token);
    if (nextRevoked || nextPasscodeHash) {
      await Promise.allSettled([
        rtdbRequest(
          'PUT',
          url,
          `mizwork/liveFeeds/${encodeURIComponent(input.token)}`,
          { _proof: ownerHash, data: null },
          authToken
        ),
        rtdbRequest('DELETE', url, `mizwork/owners/${feedKey}`, undefined, authToken),
      ]);
    } else if (nextPlainProject) {
      await rtdbRequest(
        'PUT',
        url,
        `mizwork/liveFeeds/${encodeURIComponent(input.token)}`,
        {
          _proof: ownerHash,
          data: { project: nextPlainProject, updatedAt: nextPlainProject.updatedAt || now },
        },
        authToken
      );
    }

    return indexToCloudShare(updatedIndex, url);
  },

  async deleteShare(config: StorageConfig, token: string, projectId: string): Promise<void> {
    const { url, ownerHash, authToken } = await getFirebaseOwnerContext(config);
    const feedKey = await getFirebaseShareLiveFeedKey(token);
    await Promise.allSettled([
      rtdbRequest('DELETE', url, `mizwork/shares/${token}`, undefined, authToken),
      rtdbRequest(
        'PUT',
        url,
        `mizwork/liveFeeds/${encodeURIComponent(token)}`,
        { _proof: ownerHash, data: null },
        authToken
      ),
      rtdbRequest('DELETE', url, `mizwork/liveFeeds/${encodeURIComponent(token)}`, undefined, authToken),
      rtdbRequest('DELETE', url, `mizwork/owners/${feedKey}`, undefined, authToken),
    ]);
    await rtdbRequest(
      'DELETE',
      url,
      `mizwork/owners/${ownerHash}/shareIndex/${projectId}/${token}`,
      undefined,
      authToken
    );
  },

  async openShare(
    pointer: LiveSharePointer,
    passcodeHash?: string,
    rawPasscode?: string
  ): Promise<OpenLiveShareResult> {
    if (pointer.p !== 'firebase') {
      return { ok: false, status: 'error', message: 'Invalid Firebase live share pointer.' };
    }
    try {
      const res = await rtdbRequest<StoredShareEnvelope>(
        'GET',
        pointer.url,
        `mizwork/shares/${pointer.t}`
      );
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          status: 'revoked',
          message: 'Access to this shared project has been revoked by the owner.',
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          status: 'error',
          message: res.errorMessage || 'Unable to load Firebase live share.',
        };
      }
      if (!res.data) {
        return {
          ok: false,
          status: 'not_found',
          message: 'Share link was not found or has been deleted.',
        };
      }
      let effectiveEnvelope = res.data;
      if (!effectiveEnvelope.revoked && !effectiveEnvelope.encryptedProject && !effectiveEnvelope.passcodeHash) {
        let liveRes = await rtdbRequest<{ project?: Project; updatedAt?: string }>(
          'GET',
          pointer.url,
          getFirebaseLiveFeedDataPath(pointer.t)
        );
        if (!liveRes.ok || !liveRes.data?.project) {
          const feedKey = await getFirebaseShareLiveFeedKey(pointer.t);
          liveRes = await rtdbRequest<{ project?: Project; updatedAt?: string }>(
            'GET',
            pointer.url,
            `mizwork/owners/${feedKey}/live`
          );
        }
        if (liveRes.ok && liveRes.data?.project) {
          const baseMs = Date.parse(effectiveEnvelope.project?.updatedAt || effectiveEnvelope.updatedAt || '') || 0;
          const liveMs = Date.parse(liveRes.data.project.updatedAt || liveRes.data.updatedAt || '') || 0;
          if (liveMs >= baseMs) {
            effectiveEnvelope = {
              ...effectiveEnvelope,
              project: liveRes.data.project,
              updatedAt: liveRes.data.updatedAt || liveRes.data.project.updatedAt || effectiveEnvelope.updatedAt,
            };
          }
        }
      }
      return await evaluateEnvelopeForVisitor(effectiveEnvelope, pointer, passcodeHash, true, rawPasscode);
    } catch (err) {
      return {
        ok: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Network error opening Firebase share.',
      };
    }
  },

  async saveSharedProject(
    pointer: LiveSharePointer,
    project: Project,
    passcodeHash?: string,
    rawPasscode?: string
  ): Promise<SaveSharedProjectResult> {
    if (pointer.p !== 'firebase') {
      return { ok: false, status: 'error', message: 'Invalid Firebase live share pointer.' };
    }
    const verify = await this.openShare(pointer, passcodeHash, rawPasscode);
    if (!verify.ok) {
      return {
        ok: false,
        status: verify.status === 'passcode_required' ? 'invalid_passcode' : verify.status,
        message: verify.message,
      };
    }
    if (!canPermissionsWriteBack(verify.permissions)) {
      return {
        ok: false,
        status: 'forbidden',
        message: 'Live write-back is disabled for this share link.',
      };
    }

    const stamped: Project = {
      ...project,
      id: verify.project.id,
      updatedAt: new Date().toISOString(),
    };

    const writeRes = await rtdbRequest(
      'PUT',
      pointer.url,
      `mizwork/shares/${pointer.t}/project`,
      stamped
    );
    if (!writeRes.ok) {
      return {
        ok: false,
        status: writeRes.status === 401 || writeRes.status === 403 ? 'forbidden' : 'error',
        message: writeRes.errorMessage || 'Firebase denied saving shared project.',
      };
    }

    await rtdbRequest(
      'PUT',
      pointer.url,
      getFirebaseLiveFeedDataPath(pointer.t),
      { project: stamped, updatedAt: stamped.updatedAt }
    ).catch(() => {});

    return { ok: true, updatedAt: stamped.updatedAt };
  },
};
