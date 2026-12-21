import type { Project, SharePayloadMeta, SharePermissions, Workspace } from './workflow';

export type StorageProviderType = 'local' | 'supabase' | 'firebase' | 'gdrive' | 'custom_api';

export interface SupabaseConfig {
  projectUrl: string;
  anonKey: string;
  ownerSecret: string;
}

export interface FirebaseConfig {
  databaseUrl: string;
  authToken?: string;
  ownerSecret: string;
}

export interface GoogleDriveConfig {
  clientId: string;
  apiKey?: string;
  accessToken?: string;
  tokenExpiresAt?: string;
  folderId?: string;
  userEmail?: string;
}

export interface CustomApiConfig {
  baseUrl: string;
  apiKey: string;
}

export interface DeviceSessionRecord {
  deviceId: string;
  deviceName: string;
  provider: Exclude<StorageProviderType, 'local'>;
  createdAt: string;
  lastSeenAt: string;
  revoked?: boolean;
}

export interface SavedAccountProfile {
  id: string;
  label: string;
  provider: Exclude<StorageProviderType, 'local'>;
  addedAt: string;
  lastUsedAt: string;
  supabase?: SupabaseConfig;
  firebase?: FirebaseConfig;
  gdrive?: GoogleDriveConfig;
  customApi?: CustomApiConfig;
}

export interface StorageConfig {
  provider: StorageProviderType;
  autoSync: boolean;
  rememberCredentials: boolean;
  approvalRelayUrl?: string;
  supabase: SupabaseConfig;
  firebase: FirebaseConfig;
  gdrive: GoogleDriveConfig;
  customApi: CustomApiConfig;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

/**
 * Compact public pointer encoded inside #live= URLs.
 * IMPORTANT: Never store owner secrets (ownerSecret, authToken, accessToken, apiKey) here.
 */
export type LiveSharePointer =
  | {
      v: 1;
      p: 'supabase';
      url: string;
      key: string;
      t: string;
    }
  | {
      v: 1;
      p: 'firebase';
      url: string;
      t: string;
    }
  | {
      v: 1;
      p: 'gdrive';
      fid: string;
      key?: string;
      t: string;
    }
  | {
      v: 1;
      p: 'custom_api';
      url: string;
      t: string;
    };

export interface CloudShareRecord {
  token: string;
  projectId: string;
  provider: Exclude<StorageProviderType, 'local'>;
  shareLabel?: string;
  permissions: SharePermissions;
  hasPasscode: boolean;
  expiresAt?: string;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
  accessCount?: number;
  pointer: LiveSharePointer;
}

export interface CreateCloudShareInput {
  project: Project;
  permissions: SharePermissions;
  shareLabel?: string;
  expiresAt?: string;
  passcodeHash?: string;
  rawPasscode?: string;
}

export interface UpdateCloudShareInput {
  token: string;
  projectId: string;
  shareLabel?: string;
  permissions?: SharePermissions;
  passcodeHash?: string;
  rawPasscode?: string;
  clearPasscode?: boolean;
  expiresAt?: string;
  clearExpiry?: boolean;
  revoked?: boolean;
  projectSnapshot?: Project;
}

export type OpenLiveShareResult =
  | {
      ok: true;
      project: Project;
      permissions: SharePermissions;
      meta: SharePayloadMeta;
      pointer: LiveSharePointer;
      revoked: false;
      expired: false;
      supportsWriteBack: boolean;
      updatedAt: string;
    }
  | {
      ok: false;
      status: 'passcode_required' | 'invalid_passcode' | 'revoked' | 'expired' | 'not_found' | 'error';
      projectName?: string;
      expiresAt?: string;
      message: string;
    };

export type SaveSharedProjectResult =
  | {
      ok: true;
      updatedAt: string;
    }
  | {
      ok: false;
      status: 'revoked' | 'expired' | 'forbidden' | 'invalid_passcode' | 'not_found' | 'error';
      message: string;
    };

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  needsSchemaSetup?: boolean;
  details?: string;
}

export interface StorageProviderAdapter {
  readonly provider: Exclude<StorageProviderType, 'local'>;
  readonly supportsLiveWriteBack: boolean;
  testConnection(config: StorageConfig): Promise<ConnectionTestResult>;
  listProjects(config: StorageConfig): Promise<Project[]>;
  saveProject(config: StorageConfig, project: Project): Promise<void>;
  deleteProject(config: StorageConfig, projectId: string): Promise<void>;
  listWorkspaces?(config: StorageConfig): Promise<Workspace[]>;
  saveWorkspaces?(config: StorageConfig, workspaces: Workspace[]): Promise<void>;
  listDevices?(config: StorageConfig): Promise<DeviceSessionRecord[]>;
  upsertDevice?(config: StorageConfig, device: DeviceSessionRecord): Promise<void>;
  revokeDevice?(config: StorageConfig, deviceId: string): Promise<void>;
  createShare(config: StorageConfig, input: CreateCloudShareInput): Promise<CloudShareRecord>;
  listShares(config: StorageConfig, projectId: string): Promise<CloudShareRecord[]>;
  updateShare(config: StorageConfig, input: UpdateCloudShareInput): Promise<CloudShareRecord>;
  deleteShare(config: StorageConfig, token: string, projectId: string): Promise<void>;
  openShare(
    pointer: LiveSharePointer,
    passcodeHash?: string,
    rawPasscode?: string
  ): Promise<OpenLiveShareResult>;
  saveSharedProject(
    pointer: LiveSharePointer,
    project: Project,
    passcodeHash?: string,
    rawPasscode?: string
  ): Promise<SaveSharedProjectResult>;
}
