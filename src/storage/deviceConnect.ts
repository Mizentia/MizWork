import { useStorageStore } from '../store/useStorageStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { StorageConfig } from '../types/storage';
import type { DeviceSyncPayload, RemoteStorageProvider } from '../utils/deviceLink';
import { formatProviderError, getStorageAdapter } from './storageManager';

export interface ConnectDeviceResult {
  ok: boolean;
  provider: RemoteStorageProvider;
  needsGoogleSignIn?: boolean;
  pulledCount: number;
  added: number;
  updated: number;
  message: string;
}

export interface ConnectDeviceOptions {
  /** Whether to persist credentials to localStorage (false = sessionStorage only). */
  rememberCredentials?: boolean;
}

/**
 * Applies a decrypted DeviceSyncPayload into local storage config, verifies the remote backend,
 * activates it, and automatically pulls & merges existing cloud projects onto this device.
 * Atomically rolls back to the previous config if verification or initial sync fails.
 */
export async function connectDeviceFromPayload(
  payload: DeviceSyncPayload,
  onWithSuppressedSync?: (fn: () => void) => void,
  options?: ConnectDeviceOptions
): Promise<ConnectDeviceResult> {
  const storage = useStorageStore.getState();
  // Automatically preserve any currently logged-in / configured cloud account BEFORE connecting a new one!
  if (storage.provider !== 'local') {
    storage.saveCurrentAccountToProfiles(storage.provider);
  }
  storage.saveCurrentAccountToProfiles(payload.provider);

  const previousConfig: StorageConfig = {
    provider: storage.provider,
    autoSync: storage.autoSync,
    rememberCredentials: storage.rememberCredentials,
    approvalRelayUrl: storage.approvalRelayUrl ?? '',
    supabase: { ...storage.supabase },
    firebase: { ...storage.firebase },
    gdrive: { ...storage.gdrive },
    customApi: { ...storage.customApi },
  };
  const remember =
    options?.rememberCredentials !== undefined
      ? options.rememberCredentials
      : storage.rememberCredentials;

  storage.setRememberCredentials(remember);

  if (payload.provider === 'supabase' && payload.supabase) {
    storage.updateSupabaseConfig(payload.supabase);
  } else if (payload.provider === 'firebase' && payload.firebase) {
    storage.updateFirebaseConfig(payload.firebase);
  } else if (payload.provider === 'gdrive' && payload.gdrive) {
    storage.updateGoogleDriveConfig({
      clientId: payload.gdrive.clientId,
      apiKey: payload.gdrive.apiKey ?? '',
      folderId: payload.gdrive.folderId ?? '',
      userEmail: payload.gdrive.userEmail ?? '',
      accessToken: '',
      tokenExpiresAt: '',
    });
    return {
      ok: true,
      provider: 'gdrive',
      needsGoogleSignIn: true,
      pulledCount: 0,
      added: 0,
      updated: 0,
      message:
        'Google Drive settings imported! Click "Sign in with Google" once to finish connecting this device.',
    };
  } else if (payload.provider === 'custom_api' && payload.customApi) {
    storage.updateCustomApiConfig(payload.customApi);
  } else {
    storage.restoreConfig(previousConfig);
    return {
      ok: false,
      provider: payload.provider,
      pulledCount: 0,
      added: 0,
      updated: 0,
      message: 'Decrypted device bundle did not contain valid provider credentials.',
    };
  }

  const adapter = getStorageAdapter(payload.provider);
  if (!adapter) {
    storage.restoreConfig(previousConfig);
    return {
      ok: false,
      provider: payload.provider,
      pulledCount: 0,
      added: 0,
      updated: 0,
      message: 'Unsupported storage provider.',
    };
  }

  const latest = useStorageStore.getState();
  const cfg: StorageConfig = {
    provider: payload.provider,
    autoSync: latest.autoSync,
    rememberCredentials: remember,
    approvalRelayUrl: latest.approvalRelayUrl ?? '',
    supabase: latest.supabase,
    firebase: latest.firebase,
    gdrive: latest.gdrive,
    customApi: latest.customApi,
  };

  latest.setSyncState('syncing', null);
  try {
    const testRes = await adapter.testConnection(cfg);
    if (!testRes.ok) {
      useStorageStore.getState().restoreConfig(previousConfig);
      useStorageStore.getState().setSyncState('error', testRes.message);
      return {
        ok: false,
        provider: payload.provider,
        pulledCount: 0,
        added: 0,
        updated: 0,
        message: testRes.message,
      };
    }

    const [remoteProjects, remoteWorkspaces] = await Promise.all([
      adapter.listProjects(cfg),
      adapter.listWorkspaces ? adapter.listWorkspaces(cfg).catch(() => []) : Promise.resolve([]),
    ]);
    let summary = { added: 0, updated: 0 };
    const applyMerge = () => {
      summary = useWorkflowStore.getState().mergeCloudProjects(remoteProjects, {
        forceRemote: true,
        remoteWorkspaces,
        provider: payload.provider,
      });
    };
    if (onWithSuppressedSync) {
      onWithSuppressedSync(applyMerge);
    } else {
      applyMerge();
    }

    useStorageStore.getState().setProvider(payload.provider);
    useStorageStore.getState().saveCurrentAccountToProfiles(payload.provider);
    useStorageStore.getState().setConnectionVerified(true);
    useStorageStore.getState().setSyncState('synced', null);

    return {
      ok: true,
      provider: payload.provider,
      pulledCount: remoteProjects.length,
      added: summary.added,
      updated: summary.updated,
      message:
        remoteProjects.length === 0
          ? 'Device linked & activated! No remote projects found yet.'
          : `Device linked! Pulled ${remoteProjects.length} project(s) (${summary.added} added, ${summary.updated} updated).`,
    };
  } catch (err) {
    const msg = formatProviderError(err, 'Could not connect and pull from storage.');
    useStorageStore.getState().restoreConfig(previousConfig);
    useStorageStore.getState().setSyncState('error', msg);
    return {
      ok: false,
      provider: payload.provider,
      pulledCount: 0,
      added: 0,
      updated: 0,
      message: msg,
    };
  }
}
