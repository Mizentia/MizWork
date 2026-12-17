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
import { generateSecureToken, sha256Hex } from '../../utils/crypto';
import { sanitizePermissions } from '../../utils/shareLink';
import {
  buildPointerForProvider,
  normalizeBaseUrl,
  normalizePermissionsForStorage,
  normalizeProjectFromRemote,
} from './sharedHelpers';

interface SupabaseRpcError extends Error {
  status?: number;
  code?: string;
}

async function callSupabaseRpc<T>(
  projectUrl: string,
  anonKey: string,
  fnName: string,
  args?: Record<string, unknown>
): Promise<T> {
  const baseUrl = normalizeBaseUrl(projectUrl, 'Supabase Project URL');
  const trimmedKey = anonKey.trim();
  if (!trimmedKey) {
    throw new Error('Supabase Anon / Publishable Key is required.');
  }

  const res = await fetch(`${baseUrl}/rest/v1/rpc/${encodeURIComponent(fnName)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: trimmedKey,
      Authorization: `Bearer ${trimmedKey}`,
    },
    body: JSON.stringify(args ?? {}),
  });

  const rawText = await res.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as unknown;
    } catch {
      parsed = rawText;
    }
  }

  if (!res.ok) {
    const errObj =
      typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    const msg =
      (typeof errObj.message === 'string' && errObj.message) ||
      (typeof errObj.error === 'string' && errObj.error) ||
      `Supabase request failed (HTTP ${res.status})`;
    const error = new Error(msg) as SupabaseRpcError;
    error.status = res.status;
    error.code = typeof errObj.code === 'string' ? errObj.code : undefined;
    throw error;
  }

  return parsed as T;
}

async function getSupabaseOwnerContext(config: StorageConfig) {
  const url = normalizeBaseUrl(config.supabase.projectUrl, 'Supabase Project URL');
  const anonKey = config.supabase.anonKey.trim();
  const ownerSecret = config.supabase.ownerSecret.trim();
  if (!anonKey) throw new Error('Supabase Anon Key is required.');
  if (!ownerSecret) throw new Error('Supabase Owner Secret is required to scope your projects.');
  const ownerHash = await sha256Hex(ownerSecret);
  return { url, anonKey, ownerHash };
}

function mapSupabaseShareRow(
  raw: Record<string, unknown>,
  projectUrl: string,
  anonKey: string
): CloudShareRecord {
  const token = String(raw.token ?? '');
  return {
    token,
    projectId: String(raw.projectId ?? ''),
    provider: 'supabase',
    shareLabel: typeof raw.shareLabel === 'string' && raw.shareLabel ? raw.shareLabel : undefined,
    permissions: sanitizePermissions(raw.permissions),
    hasPasscode: Boolean(raw.hasPasscode),
    expiresAt: typeof raw.expiresAt === 'string' && raw.expiresAt ? raw.expiresAt : undefined,
    revoked: Boolean(raw.revoked),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    accessCount: typeof raw.accessCount === 'number' ? raw.accessCount : 0,
    pointer: buildPointerForProvider('supabase', {
      url: projectUrl,
      key: anonKey,
      token,
    }),
  };
}

export const supabaseAdapter: StorageProviderAdapter = {
  provider: 'supabase',
  supportsLiveWriteBack: true,

  async testConnection(config: StorageConfig): Promise<ConnectionTestResult> {
    try {
      const { url, anonKey } = await getSupabaseOwnerContext(config);
      await callSupabaseRpc(url, anonKey, 'mizwork_ping');
      return {
        ok: true,
        message: 'Connected cleanly to your Supabase project with MizWork BYOD schema installed.',
      };
    } catch (err) {
      const rpcErr = err as SupabaseRpcError;
      const msg = rpcErr?.message || 'Failed to connect to Supabase.';
      const missingFn =
        rpcErr?.status === 404 ||
        rpcErr?.code === 'PGRST202' ||
        msg.toLowerCase().includes('could not find the function') ||
        msg.toLowerCase().includes('mizwork_ping');

      if (missingFn) {
        return {
          ok: false,
          needsSchemaSetup: true,
          message:
            'Supabase project is reachable, but the MizWork tables & RPC schema are not installed yet.',
          details: 'Copy and run the Setup SQL script in your Supabase SQL Editor, then click Test Connection again.',
        };
      }
      return { ok: false, message: msg };
    }
  },

  async listProjects(config: StorageConfig): Promise<Project[]> {
    const { url, anonKey, ownerHash } = await getSupabaseOwnerContext(config);
    const rows = await callSupabaseRpc<unknown>(url, anonKey, 'mizwork_owner_list_projects', {
      p_owner_secret_hash: ownerHash,
    });
    if (!Array.isArray(rows)) return [];

    const out: Project[] = [];
    for (const item of rows) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const payload =
        row.payload && typeof row.payload === 'object'
          ? (row.payload as Record<string, unknown>)
          : {};
      const mergedRaw: Record<string, unknown> = {
        ...payload,
        id: row.id ?? payload.id,
        workspaceId: row.workspaceId ?? payload.workspaceId ?? 'ws-1',
        name: row.name ?? payload.name,
        description: row.description ?? payload.description ?? '',
        color: row.color ?? payload.color ?? '#6366f1',
        updatedAt: row.updatedAt ?? payload.updatedAt,
      };
      const normalized = normalizeProjectFromRemote(mergedRaw, String(mergedRaw.workspaceId), {
        preserveId: true,
        preserveName: true,
        preserveUpdatedAt: true,
      });
      if (normalized) out.push(normalized);
    }
    return out;
  },

  async saveProject(config: StorageConfig, project: Project): Promise<void> {
    const { url, anonKey, ownerHash } = await getSupabaseOwnerContext(config);
    await callSupabaseRpc(url, anonKey, 'mizwork_owner_upsert_project', {
      p_owner_secret_hash: ownerHash,
      p_project_id: project.id,
      p_workspace_id: project.workspaceId,
      p_name: project.name,
      p_description: project.description ?? '',
      p_color: project.color || '#6366f1',
      p_payload: project,
    });
  },

  async deleteProject(config: StorageConfig, projectId: string): Promise<void> {
    const { url, anonKey, ownerHash } = await getSupabaseOwnerContext(config);
    await callSupabaseRpc(url, anonKey, 'mizwork_owner_delete_project', {
      p_owner_secret_hash: ownerHash,
      p_project_id: projectId,
    });
  },

  async createShare(config: StorageConfig, input: CreateCloudShareInput): Promise<CloudShareRecord> {
    await this.saveProject(config, input.project);
    const { url, anonKey, ownerHash } = await getSupabaseOwnerContext(config);
    const token = generateSecureToken(18);
    const perms = normalizePermissionsForStorage(input.permissions);

    const row = await callSupabaseRpc<Record<string, unknown>>(
      url,
      anonKey,
      'mizwork_owner_create_share',
      {
        p_owner_secret_hash: ownerHash,
        p_project_id: input.project.id,
        p_token: token,
        p_label: input.shareLabel?.trim() || null,
        p_permissions: perms,
        p_passcode_hash: input.passcodeHash || null,
        p_expires_at: input.expiresAt || null,
      }
    );
    return mapSupabaseShareRow(row, url, anonKey);
  },

  async listShares(config: StorageConfig, projectId: string): Promise<CloudShareRecord[]> {
    const { url, anonKey, ownerHash } = await getSupabaseOwnerContext(config);
    const rows = await callSupabaseRpc<unknown>(url, anonKey, 'mizwork_owner_list_shares', {
      p_owner_secret_hash: ownerHash,
      p_project_id: projectId,
    });
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map((row) => mapSupabaseShareRow(row, url, anonKey));
  },

  async updateShare(config: StorageConfig, input: UpdateCloudShareInput): Promise<CloudShareRecord> {
    const { url, anonKey, ownerHash } = await getSupabaseOwnerContext(config);
    const row = await callSupabaseRpc<Record<string, unknown>>(
      url,
      anonKey,
      'mizwork_owner_update_share',
      {
        p_owner_secret_hash: ownerHash,
        p_token: input.token,
        p_label: input.shareLabel !== undefined ? input.shareLabel : null,
        p_permissions:
          input.permissions !== undefined
            ? normalizePermissionsForStorage(input.permissions)
            : null,
        p_passcode_hash: input.passcodeHash ?? null,
        p_clear_passcode: Boolean(input.clearPasscode),
        p_expires_at: input.expiresAt ?? null,
        p_clear_expiry: Boolean(input.clearExpiry),
        p_revoked: input.revoked !== undefined ? input.revoked : null,
      }
    );
    return mapSupabaseShareRow(row, url, anonKey);
  },

  async deleteShare(config: StorageConfig, token: string): Promise<void> {
    const { url, anonKey, ownerHash } = await getSupabaseOwnerContext(config);
    await callSupabaseRpc(url, anonKey, 'mizwork_owner_delete_share', {
      p_owner_secret_hash: ownerHash,
      p_token: token,
    });
  },

  async openShare(pointer: LiveSharePointer, passcodeHash?: string): Promise<OpenLiveShareResult> {
    if (pointer.p !== 'supabase') {
      return { ok: false, status: 'error', message: 'Invalid Supabase live share pointer.' };
    }
    try {
      const res = await callSupabaseRpc<Record<string, unknown>>(
        pointer.url,
        pointer.key,
        'mizwork_open_share',
        {
          p_token: pointer.t,
          p_passcode_hash: passcodeHash ?? null,
        }
      );

      if (!res || !res.ok) {
        const status =
          res?.status === 'passcode_required' ||
          res?.status === 'invalid_passcode' ||
          res?.status === 'revoked' ||
          res?.status === 'expired' ||
          res?.status === 'not_found'
            ? res.status
            : 'error';
        return {
          ok: false,
          status,
          projectName: typeof res?.projectName === 'string' ? res.projectName : undefined,
          expiresAt: typeof res?.expiresAt === 'string' ? res.expiresAt : undefined,
          message:
            typeof res?.message === 'string' ? res.message : 'Unable to open Supabase live share.',
        };
      }

      const project = normalizeProjectFromRemote(res.project, 'ws-shared', {
        preserveId: true,
        preserveName: true,
        preserveUpdatedAt: true,
      });
      if (!project) {
        return {
          ok: false,
          status: 'not_found',
          message: 'Shared project payload is invalid or missing cards.',
        };
      }

      const permissions = sanitizePermissions(res.permissions);
      return {
        ok: true,
        project,
        permissions,
        meta: {
          version: 1,
          sharedAt: typeof res.sharedAt === 'string' ? res.sharedAt : new Date().toISOString(),
          ...(typeof res.shareLabel === 'string' && res.shareLabel
            ? { shareLabel: res.shareLabel }
            : {}),
          ...(typeof res.expiresAt === 'string' && res.expiresAt
            ? { expiresAt: res.expiresAt }
            : {}),
        },
        pointer,
        revoked: false,
        expired: false,
        supportsWriteBack: Boolean(permissions.allowLiveWriteBack),
        updatedAt: typeof res.updatedAt === 'string' ? res.updatedAt : project.updatedAt,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Network error opening Supabase live share.',
      };
    }
  },

  async saveSharedProject(
    pointer: LiveSharePointer,
    project: Project,
    passcodeHash?: string
  ): Promise<SaveSharedProjectResult> {
    if (pointer.p !== 'supabase') {
      return { ok: false, status: 'error', message: 'Invalid Supabase live share pointer.' };
    }
    try {
      const payload: Project = {
        ...project,
        updatedAt: new Date().toISOString(),
      };
      const res = await callSupabaseRpc<Record<string, unknown>>(
        pointer.url,
        pointer.key,
        'mizwork_save_shared_project',
        {
          p_token: pointer.t,
          p_passcode_hash: passcodeHash ?? null,
          p_payload: payload,
        }
      );

      if (!res || !res.ok) {
        const status =
          res?.status === 'revoked' ||
          res?.status === 'expired' ||
          res?.status === 'forbidden' ||
          res?.status === 'invalid_passcode' ||
          res?.status === 'not_found'
            ? res.status
            : 'error';
        return {
          ok: false,
          status,
          message: typeof res?.message === 'string' ? res.message : 'Could not save live changes.',
        };
      }

      return {
        ok: true,
        updatedAt: typeof res.updatedAt === 'string' ? res.updatedAt : payload.updatedAt,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Failed to sync changes to Supabase.',
      };
    }
  },
};
