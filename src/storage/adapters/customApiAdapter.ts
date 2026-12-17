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
  normalizeBaseUrl,
  normalizePermissionsForStorage,
  normalizeProjectFromRemote,
} from './sharedHelpers';

async function apiRequest<T>(
  baseUrl: string,
  path: string,
  init: RequestInit = {},
  apiKey?: string
): Promise<{ status: number; ok: boolean; data: T | null; errorMessage?: string }> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (apiKey?.trim()) {
    headers.set('Authorization', `Bearer ${apiKey.trim()}`);
  }

  const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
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
    const obj =
      typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    const errorMessage =
      (typeof obj.message === 'string' && obj.message) ||
      (typeof obj.error === 'string' && obj.error) ||
      `Custom API error (HTTP ${res.status})`;
    return { status: res.status, ok: false, data: parsed as T | null, errorMessage };
  }

  return { status: res.status, ok: true, data: parsed as T | null };
}

function getCustomApiContext(config: StorageConfig) {
  const baseUrl = normalizeBaseUrl(config.customApi.baseUrl, 'Custom API URL');
  const apiKey = config.customApi.apiKey.trim();
  if (!apiKey) {
    throw new Error('Owner API Key is required for Custom REST API.');
  }
  return { baseUrl, apiKey };
}

function mapApiShare(raw: Record<string, unknown>, baseUrl: string): CloudShareRecord {
  const token = String(raw.token ?? '');
  return {
    token,
    projectId: String(raw.projectId ?? ''),
    provider: 'custom_api',
    shareLabel: typeof raw.shareLabel === 'string' && raw.shareLabel ? raw.shareLabel : undefined,
    permissions: sanitizePermissions(raw.permissions),
    hasPasscode: Boolean(raw.hasPasscode),
    expiresAt: typeof raw.expiresAt === 'string' && raw.expiresAt ? raw.expiresAt : undefined,
    revoked: Boolean(raw.revoked),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    accessCount: typeof raw.accessCount === 'number' ? raw.accessCount : 0,
    pointer: buildPointerForProvider('custom_api', { url: baseUrl, token }),
  };
}

export const customApiAdapter: StorageProviderAdapter = {
  provider: 'custom_api',
  supportsLiveWriteBack: true,

  async testConnection(config: StorageConfig): Promise<ConnectionTestResult> {
    try {
      const { baseUrl, apiKey } = getCustomApiContext(config);
      const res = await apiRequest<{ ok?: boolean }>(baseUrl, '/health', { method: 'GET' }, apiKey);
      if (!res.ok) {
        return {
          ok: false,
          needsSchemaSetup: res.status === 404,
          message: res.errorMessage || 'Health check failed.',
        };
      }
      return { ok: true, message: 'Connected to your Custom REST API backend.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Custom API connection failed.',
      };
    }
  },

  async listProjects(config: StorageConfig): Promise<Project[]> {
    const { baseUrl, apiKey } = getCustomApiContext(config);
    const res = await apiRequest<{ projects?: unknown[] } | unknown[]>(
      baseUrl,
      '/projects',
      { method: 'GET' },
      apiKey
    );
    if (!res.ok) {
      throw new Error(res.errorMessage || 'Failed to list projects from Custom API.');
    }

    const rawList = Array.isArray(res.data)
      ? res.data
      : res.data && typeof res.data === 'object' && Array.isArray(res.data.projects)
      ? res.data.projects
      : [];

    return rawList
      .map((item) =>
        normalizeProjectFromRemote(item, 'ws-1', {
          preserveId: true,
          preserveName: true,
          preserveUpdatedAt: true,
        })
      )
      .filter((p): p is Project => p !== null);
  },

  async saveProject(config: StorageConfig, project: Project): Promise<void> {
    const { baseUrl, apiKey } = getCustomApiContext(config);
    const res = await apiRequest(
      baseUrl,
      `/projects/${encodeURIComponent(project.id)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          ...project,
          updatedAt: project.updatedAt || new Date().toISOString(),
        }),
      },
      apiKey
    );
    if (!res.ok) {
      throw new Error(res.errorMessage || 'Failed to save project to Custom API.');
    }
  },

  async deleteProject(config: StorageConfig, projectId: string): Promise<void> {
    const { baseUrl, apiKey } = getCustomApiContext(config);
    const res = await apiRequest(
      baseUrl,
      `/projects/${encodeURIComponent(projectId)}`,
      { method: 'DELETE' },
      apiKey
    );
    if (!res.ok) {
      throw new Error(res.errorMessage || 'Failed to delete project from Custom API.');
    }
  },

  async createShare(config: StorageConfig, input: CreateCloudShareInput): Promise<CloudShareRecord> {
    await this.saveProject(config, input.project);
    const { baseUrl, apiKey } = getCustomApiContext(config);
    const token = generateSecureToken(18);
    const perms = normalizePermissionsForStorage(input.permissions);

    const res = await apiRequest<Record<string, unknown>>(
      baseUrl,
      '/shares',
      {
        method: 'POST',
        body: JSON.stringify({
          token,
          projectId: input.project.id,
          ...(input.shareLabel?.trim() ? { shareLabel: input.shareLabel.trim() } : {}),
          permissions: perms,
          ...(input.passcodeHash ? { passcodeHash: input.passcodeHash } : {}),
          ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
        }),
      },
      apiKey
    );

    if (!res.ok || !res.data) {
      throw new Error(res.errorMessage || 'Failed to create share on Custom API.');
    }
    const shareObj =
      res.data.share && typeof res.data.share === 'object'
        ? (res.data.share as Record<string, unknown>)
        : res.data;
    return mapApiShare(shareObj, baseUrl);
  },

  async listShares(config: StorageConfig, projectId: string): Promise<CloudShareRecord[]> {
    const { baseUrl, apiKey } = getCustomApiContext(config);
    const res = await apiRequest<{ shares?: unknown[] } | unknown[]>(
      baseUrl,
      `/projects/${encodeURIComponent(projectId)}/shares`,
      { method: 'GET' },
      apiKey
    );
    if (!res.ok) {
      throw new Error(res.errorMessage || 'Failed to list shares on Custom API.');
    }

    const list = Array.isArray(res.data)
      ? res.data
      : res.data && typeof res.data === 'object' && Array.isArray(res.data.shares)
      ? res.data.shares
      : [];

    return list
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => mapApiShare(item, baseUrl));
  },

  async updateShare(config: StorageConfig, input: UpdateCloudShareInput): Promise<CloudShareRecord> {
    const { baseUrl, apiKey } = getCustomApiContext(config);
    const body: Record<string, unknown> = {};
    if (input.shareLabel !== undefined) body.shareLabel = input.shareLabel.trim();
    if (input.permissions !== undefined) {
      body.permissions = normalizePermissionsForStorage(input.permissions);
    }
    if (input.clearPasscode) body.clearPasscode = true;
    else if (input.passcodeHash) body.passcodeHash = input.passcodeHash;
    if (input.clearExpiry) body.clearExpiry = true;
    else if (input.expiresAt !== undefined) body.expiresAt = input.expiresAt;
    if (input.revoked !== undefined) body.revoked = input.revoked;

    const res = await apiRequest<Record<string, unknown>>(
      baseUrl,
      `/shares/${encodeURIComponent(input.token)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      apiKey
    );
    if (!res.ok || !res.data) {
      throw new Error(res.errorMessage || 'Failed to update share on Custom API.');
    }
    const shareObj =
      res.data.share && typeof res.data.share === 'object'
        ? (res.data.share as Record<string, unknown>)
        : res.data;
    return mapApiShare(shareObj, baseUrl);
  },

  async deleteShare(config: StorageConfig, token: string): Promise<void> {
    const { baseUrl, apiKey } = getCustomApiContext(config);
    const res = await apiRequest(
      baseUrl,
      `/shares/${encodeURIComponent(token)}`,
      { method: 'DELETE' },
      apiKey
    );
    if (!res.ok) {
      throw new Error(res.errorMessage || 'Failed to delete share on Custom API.');
    }
  },

  async openShare(pointer: LiveSharePointer, passcodeHash?: string): Promise<OpenLiveShareResult> {
    if (pointer.p !== 'custom_api') {
      return { ok: false, status: 'error', message: 'Invalid Custom API live share pointer.' };
    }

    try {
      const res = await apiRequest<Record<string, unknown>>(
        pointer.url,
        `/public/shares/${encodeURIComponent(pointer.t)}/open`,
        {
          method: 'POST',
          body: JSON.stringify(passcodeHash ? { passcodeHash } : {}),
        }
      );

      const data = res.data ?? {};
      if (!res.ok || !data.ok) {
        const status =
          data.status === 'passcode_required' ||
          data.status === 'invalid_passcode' ||
          data.status === 'revoked' ||
          data.status === 'expired' ||
          data.status === 'not_found'
            ? data.status
            : res.status === 404
            ? 'not_found'
            : 'error';
        return {
          ok: false,
          status,
          projectName: typeof data.projectName === 'string' ? data.projectName : undefined,
          expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : undefined,
          message:
            typeof data.message === 'string'
              ? data.message
              : res.errorMessage || 'Could not open Custom API live share.',
        };
      }

      const project = normalizeProjectFromRemote(data.project, 'ws-shared', {
        preserveId: true,
        preserveName: true,
        preserveUpdatedAt: true,
      });
      if (!project) {
        return {
          ok: false,
          status: 'not_found',
          message: 'Shared project returned by Custom API is invalid.',
        };
      }

      const permissions = sanitizePermissions(data.permissions);
      return {
        ok: true,
        project,
        permissions,
        meta: {
          version: 1,
          sharedAt: typeof data.sharedAt === 'string' ? data.sharedAt : new Date().toISOString(),
          ...(typeof data.shareLabel === 'string' && data.shareLabel
            ? { shareLabel: data.shareLabel }
            : {}),
          ...(typeof data.expiresAt === 'string' && data.expiresAt
            ? { expiresAt: data.expiresAt }
            : {}),
        },
        pointer,
        revoked: false,
        expired: false,
        supportsWriteBack: Boolean(permissions.allowLiveWriteBack),
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : project.updatedAt,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Network error connecting to Custom API.',
      };
    }
  },

  async saveSharedProject(
    pointer: LiveSharePointer,
    project: Project,
    passcodeHash?: string
  ): Promise<SaveSharedProjectResult> {
    if (pointer.p !== 'custom_api') {
      return { ok: false, status: 'error', message: 'Invalid Custom API live share pointer.' };
    }

    try {
      const payload: Project = {
        ...project,
        updatedAt: new Date().toISOString(),
      };
      const res = await apiRequest<Record<string, unknown>>(
        pointer.url,
        `/public/shares/${encodeURIComponent(pointer.t)}/project`,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...(passcodeHash ? { passcodeHash } : {}),
            project: payload,
          }),
        }
      );

      const data = res.data ?? {};
      if (!res.ok || !data.ok) {
        const status =
          data.status === 'revoked' ||
          data.status === 'expired' ||
          data.status === 'forbidden' ||
          data.status === 'invalid_passcode' ||
          data.status === 'not_found'
            ? data.status
            : 'error';
        return {
          ok: false,
          status,
          message:
            typeof data.message === 'string'
              ? data.message
              : res.errorMessage || 'Failed to save changes to Custom API.',
        };
      }

      return {
        ok: true,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : payload.updatedAt,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Network error saving live changes.',
      };
    }
  },
};
