import type {
  LiveSharePointer,
  OpenLiveShareResult,
  SaveSharedProjectResult,
  StorageConfig,
  StorageProviderAdapter,
  StorageProviderType,
} from '../types/storage';
import type { Project } from '../types/workflow';
import { decodeLiveShareHash } from '../utils/shareLink';
import { customApiAdapter } from './adapters/customApiAdapter';
import { firebaseAdapter } from './adapters/firebaseAdapter';
import { googleDriveAdapter } from './adapters/googleDriveAdapter';
import { supabaseAdapter } from './adapters/supabaseAdapter';

const ADAPTERS: Record<Exclude<StorageProviderType, 'local'>, StorageProviderAdapter> = {
  supabase: supabaseAdapter,
  firebase: firebaseAdapter,
  gdrive: googleDriveAdapter,
  custom_api: customApiAdapter,
};

export function getStorageAdapter(
  provider: StorageProviderType
): StorageProviderAdapter | null {
  if (provider === 'local') return null;
  return ADAPTERS[provider] ?? null;
}

export function isGoogleDriveTokenExpired(config: StorageConfig): boolean {
  if (!config.gdrive.accessToken?.trim()) return true;
  if (!config.gdrive.tokenExpiresAt) return false;
  const exp = Date.parse(config.gdrive.tokenExpiresAt);
  return Number.isFinite(exp) && Date.now() > exp - 15_000;
}

export function isProviderConfigured(config: StorageConfig): boolean {
  switch (config.provider) {
    case 'local':
      return true;
    case 'supabase':
      return Boolean(
        config.supabase.projectUrl.trim() &&
          config.supabase.anonKey.trim() &&
          config.supabase.ownerSecret.trim()
      );
    case 'firebase':
      return Boolean(
        config.firebase.databaseUrl.trim() && config.firebase.ownerSecret.trim()
      );
    case 'gdrive':
      return Boolean(
        config.gdrive.clientId.trim() &&
          config.gdrive.accessToken?.trim() &&
          !isGoogleDriveTokenExpired(config)
      );
    case 'custom_api':
      return Boolean(config.customApi.baseUrl.trim() && config.customApi.apiKey.trim());
    default:
      return false;
  }
}

/**
 * Returns true when the user had a remote provider active, but session credentials are missing
 * (e.g. rememberCredentials was OFF and the browser restarted) or Google Drive OAuth token expired.
 */
export function needsSessionReauth(config: StorageConfig): boolean {
  if (config.provider === 'local') return false;
  return !isProviderConfigured(config);
}

export async function openLiveShareByPointer(
  pointer: LiveSharePointer,
  passcodeHash?: string,
  rawPasscode?: string
): Promise<OpenLiveShareResult> {
  const adapter = getStorageAdapter(pointer.p);
  if (!adapter) {
    return { ok: false, status: 'error', message: 'Unsupported live share provider.' };
  }
  return adapter.openShare(pointer, passcodeHash, rawPasscode);
}

export async function openLiveShareByHash(
  rawHash: string,
  passcodeHash?: string,
  rawPasscode?: string
): Promise<OpenLiveShareResult> {
  const decoded = decodeLiveShareHash(rawHash);
  if (!decoded.ok) {
    return { ok: false, status: 'error', message: decoded.error };
  }
  return openLiveShareByPointer(decoded.pointer, passcodeHash, rawPasscode);
}

export async function saveLiveSharedProject(
  pointer: LiveSharePointer,
  project: Project,
  passcodeHash?: string,
  rawPasscode?: string
): Promise<SaveSharedProjectResult> {
  const adapter = getStorageAdapter(pointer.p);
  if (!adapter) {
    return { ok: false, status: 'error', message: 'Unsupported live share provider.' };
  }
  return adapter.saveSharedProject(pointer, project, passcodeHash, rawPasscode);
}

export function formatProviderError(err: unknown, fallback = 'Storage operation failed.'): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (typeof err === 'string' && err.trim()) return err.trim();
  return fallback;
}
