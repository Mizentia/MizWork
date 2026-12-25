import { create } from 'zustand';
import {
  persist,
  type PersistStorage,
  type StorageValue,
} from 'zustand/middleware';
import type {
  CustomApiConfig,
  FirebaseConfig,
  GoogleDriveConfig,
  SavedAccountProfile,
  StorageConfig,
  StorageProviderType,
  SupabaseConfig,
  SyncStatus,
} from '../types/storage';
import { isAppLockEnabled, syncEncryptedVaultInBackground } from '../utils/appLock';
import { getOfflinePendingCount, isNavigatorOnline } from '../storage/offlineSyncQueue';

const STORAGE_CONFIG_KEY = 'mizwork-storage-config-v1';
const STORAGE_SECRETS_SESSION_KEY = 'mizwork-storage-secrets-session-v1';

export interface SecretBundle {
  supabase?: { anonKey?: string; ownerSecret?: string };
  firebase?: { authToken?: string; ownerSecret?: string };
  gdrive?: { apiKey?: string; accessToken?: string; tokenExpiresAt?: string };
  customApi?: { apiKey?: string };
  savedAccounts?: Record<
    string,
    {
      supabase?: { anonKey?: string; ownerSecret?: string };
      firebase?: { authToken?: string; ownerSecret?: string };
      gdrive?: { apiKey?: string; accessToken?: string; tokenExpiresAt?: string };
      customApi?: { apiKey?: string };
    }
  >;
}

interface PersistedStorageSlice extends StorageConfig {
  savedAccounts: SavedAccountProfile[];
  activeAccountId: string | null;
}

const DEFAULT_CONFIG: StorageConfig = {
  provider: 'local',
  autoSync: true,
  rememberCredentials: true,
  approvalRelayUrl: '',
  supabase: {
    projectUrl: '',
    anonKey: '',
    ownerSecret: '',
  },
  firebase: {
    databaseUrl: '',
    authToken: '',
    ownerSecret: '',
  },
  gdrive: {
    clientId: '',
    apiKey: '',
    accessToken: '',
    tokenExpiresAt: '',
    folderId: '',
    userEmail: '',
  },
  customApi: {
    baseUrl: '',
    apiKey: '',
  },
};

function safeHostLabel(urlStr: string, fallback: string): string {
  try {
    return new URL(urlStr.trim()).host || fallback;
  } catch {
    return fallback;
  }
}

function getAccountFingerprint(
  provider: Exclude<StorageProviderType, 'local'>,
  cfg: Pick<StorageConfig, 'supabase' | 'firebase' | 'gdrive' | 'customApi'>
): string {
  if (provider === 'supabase') {
    return `supabase::${cfg.supabase.projectUrl.trim().toLowerCase()}::${cfg.supabase.ownerSecret.trim()}`;
  }
  if (provider === 'firebase') {
    return `firebase::${cfg.firebase.databaseUrl.trim().toLowerCase()}::${cfg.firebase.ownerSecret.trim()}`;
  }
  if (provider === 'gdrive') {
    return `gdrive::${cfg.gdrive.clientId.trim()}::${(cfg.gdrive.userEmail ?? '').trim().toLowerCase()}`;
  }
  return `custom_api::${cfg.customApi.baseUrl.trim().toLowerCase()}::${cfg.customApi.apiKey.trim()}`;
}

function buildDefaultAccountLabel(
  provider: Exclude<StorageProviderType, 'local'>,
  cfg: Pick<StorageConfig, 'supabase' | 'firebase' | 'gdrive' | 'customApi'>
): string {
  if (provider === 'supabase') {
    const host = safeHostLabel(cfg.supabase.projectUrl, 'Supabase');
    const tail = cfg.supabase.ownerSecret.trim().slice(-4);
    return tail ? `${host} (…${tail})` : host;
  }
  if (provider === 'firebase') {
    const host = safeHostLabel(cfg.firebase.databaseUrl, 'Firebase RTDB');
    const tail = cfg.firebase.ownerSecret.trim().slice(-4);
    return tail ? `${host} (…${tail})` : host;
  }
  if (provider === 'gdrive') {
    return cfg.gdrive.userEmail?.trim() || 'Google Drive Account';
  }
  const host = safeHostLabel(cfg.customApi.baseUrl, 'Custom API');
  const tail = cfg.customApi.apiKey.trim().slice(-4);
  return tail ? `${host} (…${tail})` : host;
}

function hasMinimalProviderCreds(
  provider: Exclude<StorageProviderType, 'local'>,
  cfg: Pick<StorageConfig, 'supabase' | 'firebase' | 'gdrive' | 'customApi'>
): boolean {
  if (provider === 'supabase') {
    return Boolean(
      cfg.supabase.projectUrl.trim() &&
        cfg.supabase.anonKey.trim() &&
        cfg.supabase.ownerSecret.trim()
    );
  }
  if (provider === 'firebase') {
    return Boolean(cfg.firebase.databaseUrl.trim() && cfg.firebase.ownerSecret.trim());
  }
  if (provider === 'gdrive') {
    return Boolean(cfg.gdrive.clientId.trim());
  }
  return Boolean(cfg.customApi.baseUrl.trim() && cfg.customApi.apiKey.trim());
}

function buildProfileFromConfig(
  provider: Exclude<StorageProviderType, 'local'>,
  cfg: Pick<StorageConfig, 'supabase' | 'firebase' | 'gdrive' | 'customApi'>,
  existing?: SavedAccountProfile,
  customLabel?: string
): SavedAccountProfile {
  const now = new Date().toISOString();
  const id = existing?.id || `acc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const label = customLabel?.trim() || existing?.label || buildDefaultAccountLabel(provider, cfg);
  return {
    id,
    label,
    provider,
    addedAt: existing?.addedAt || now,
    lastUsedAt: now,
    ...(provider === 'supabase' ? { supabase: { ...cfg.supabase } } : {}),
    ...(provider === 'firebase' ? { firebase: { ...cfg.firebase } } : {}),
    ...(provider === 'gdrive' ? { gdrive: { ...cfg.gdrive } } : {}),
    ...(provider === 'custom_api' ? { customApi: { ...cfg.customApi } } : {}),
  };
}

function profileFingerprint(acc: SavedAccountProfile): string {
  return getAccountFingerprint(acc.provider, {
    supabase: acc.supabase ?? DEFAULT_CONFIG.supabase,
    firebase: acc.firebase ?? DEFAULT_CONFIG.firebase,
    gdrive: acc.gdrive ?? DEFAULT_CONFIG.gdrive,
    customApi: acc.customApi ?? DEFAULT_CONFIG.customApi,
  });
}

function stripSecrets(cfg: PersistedStorageSlice): PersistedStorageSlice {
  return {
    ...cfg,
    supabase: {
      ...cfg.supabase,
      anonKey: '',
      ownerSecret: '',
    },
    firebase: {
      ...cfg.firebase,
      authToken: '',
      ownerSecret: '',
    },
    gdrive: {
      ...cfg.gdrive,
      apiKey: '',
      accessToken: '',
      tokenExpiresAt: '',
    },
    customApi: {
      ...cfg.customApi,
      apiKey: '',
    },
    savedAccounts: (cfg.savedAccounts ?? []).map((acc) => ({
      ...acc,
      ...(acc.supabase
        ? { supabase: { ...acc.supabase, anonKey: '', ownerSecret: '' } }
        : {}),
      ...(acc.firebase
        ? { firebase: { ...acc.firebase, authToken: '', ownerSecret: '' } }
        : {}),
      ...(acc.gdrive
        ? { gdrive: { ...acc.gdrive, apiKey: '', accessToken: '', tokenExpiresAt: '' } }
        : {}),
      ...(acc.customApi ? { customApi: { ...acc.customApi, apiKey: '' } } : {}),
    })),
  };
}

function extractSecrets(cfg: PersistedStorageSlice): SecretBundle {
  const savedAccounts: NonNullable<SecretBundle['savedAccounts']> = {};
  for (const acc of cfg.savedAccounts ?? []) {
    savedAccounts[acc.id] = {
      ...(acc.supabase
        ? { supabase: { anonKey: acc.supabase.anonKey, ownerSecret: acc.supabase.ownerSecret } }
        : {}),
      ...(acc.firebase
        ? { firebase: { authToken: acc.firebase.authToken, ownerSecret: acc.firebase.ownerSecret } }
        : {}),
      ...(acc.gdrive
        ? {
            gdrive: {
              apiKey: acc.gdrive.apiKey,
              accessToken: acc.gdrive.accessToken,
              tokenExpiresAt: acc.gdrive.tokenExpiresAt,
            },
          }
        : {}),
      ...(acc.customApi ? { customApi: { apiKey: acc.customApi.apiKey } } : {}),
    };
  }
  return {
    supabase: {
      anonKey: cfg.supabase.anonKey,
      ownerSecret: cfg.supabase.ownerSecret,
    },
    firebase: {
      authToken: cfg.firebase.authToken,
      ownerSecret: cfg.firebase.ownerSecret,
    },
    gdrive: {
      apiKey: cfg.gdrive.apiKey,
      accessToken: cfg.gdrive.accessToken,
      tokenExpiresAt: cfg.gdrive.tokenExpiresAt,
    },
    customApi: {
      apiKey: cfg.customApi.apiKey,
    },
    savedAccounts,
  };
}

function mergeSecrets(cfg: PersistedStorageSlice, secrets: SecretBundle): PersistedStorageSlice {
  return {
    ...DEFAULT_CONFIG,
    ...cfg,
    supabase: {
      ...DEFAULT_CONFIG.supabase,
      ...cfg.supabase,
      anonKey: cfg.supabase?.anonKey || secrets.supabase?.anonKey || '',
      ownerSecret: cfg.supabase?.ownerSecret || secrets.supabase?.ownerSecret || '',
    },
    firebase: {
      ...DEFAULT_CONFIG.firebase,
      ...cfg.firebase,
      authToken: cfg.firebase?.authToken || secrets.firebase?.authToken || '',
      ownerSecret: cfg.firebase?.ownerSecret || secrets.firebase?.ownerSecret || '',
    },
    gdrive: {
      ...DEFAULT_CONFIG.gdrive,
      ...cfg.gdrive,
      apiKey: cfg.gdrive?.apiKey || secrets.gdrive?.apiKey || '',
      accessToken: cfg.gdrive?.accessToken || secrets.gdrive?.accessToken || '',
      tokenExpiresAt: cfg.gdrive?.tokenExpiresAt || secrets.gdrive?.tokenExpiresAt || '',
    },
    customApi: {
      ...DEFAULT_CONFIG.customApi,
      ...cfg.customApi,
      apiKey: cfg.customApi?.apiKey || secrets.customApi?.apiKey || '',
    },
    savedAccounts: (cfg.savedAccounts ?? []).map((acc) => {
      const sec = secrets.savedAccounts?.[acc.id];
      if (!sec) return acc;
      return {
        ...acc,
        ...(acc.supabase
          ? {
              supabase: {
                ...acc.supabase,
                anonKey: acc.supabase.anonKey || sec.supabase?.anonKey || '',
                ownerSecret: acc.supabase.ownerSecret || sec.supabase?.ownerSecret || '',
              },
            }
          : {}),
        ...(acc.firebase
          ? {
              firebase: {
                ...acc.firebase,
                authToken: acc.firebase.authToken || sec.firebase?.authToken || '',
                ownerSecret: acc.firebase.ownerSecret || sec.firebase?.ownerSecret || '',
              },
            }
          : {}),
        ...(acc.gdrive
          ? {
              gdrive: {
                ...acc.gdrive,
                apiKey: acc.gdrive.apiKey || sec.gdrive?.apiKey || '',
                accessToken: acc.gdrive.accessToken || sec.gdrive?.accessToken || '',
                tokenExpiresAt: acc.gdrive.tokenExpiresAt || sec.gdrive?.tokenExpiresAt || '',
              },
            }
          : {}),
        ...(acc.customApi
          ? {
              customApi: {
                ...acc.customApi,
                apiKey: acc.customApi.apiKey || sec.customApi?.apiKey || '',
              },
            }
          : {}),
      };
    }),
    activeAccountId: cfg.activeAccountId ?? null,
  };
}

function createCredentialAwareStorage(): PersistStorage<PersistedStorageSlice> {
  return {
    getItem: (name) => {
      if (typeof window === 'undefined') return null;
      try {
        const raw = window.localStorage.getItem(name);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as StorageValue<PersistedStorageSlice>;
        let sessionSecrets: SecretBundle = {};
        try {
          const rawSecrets = window.sessionStorage.getItem(STORAGE_SECRETS_SESSION_KEY);
          if (rawSecrets) {
            sessionSecrets = JSON.parse(rawSecrets) as SecretBundle;
          }
        } catch {
          sessionSecrets = {};
        }
        return {
          ...parsed,
          state: mergeSecrets(parsed.state, sessionSecrets),
        };
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      if (typeof window === 'undefined') return;
      try {
        const cfg = value.state;
        const lockActive = isAppLockEnabled();
        if (cfg.rememberCredentials && !lockActive) {
          window.localStorage.setItem(name, JSON.stringify(value));
          try {
            window.sessionStorage.removeItem(STORAGE_SECRETS_SESSION_KEY);
          } catch {
            // ignore
          }
        } else {
          const publicOnly: StorageValue<PersistedStorageSlice> = {
            ...value,
            state: stripSecrets(cfg),
          };
          window.localStorage.setItem(name, JSON.stringify(publicOnly));
          const secrets = extractSecrets(cfg);
          try {
            window.sessionStorage.setItem(
              STORAGE_SECRETS_SESSION_KEY,
              JSON.stringify(secrets)
            );
          } catch {
            // ignore
          }
          if (lockActive) {
            void syncEncryptedVaultInBackground(secrets);
          }
        }
      } catch {
        // Ignore storage quota or private browsing errors
      }
    },
    removeItem: (name) => {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.removeItem(name);
        window.sessionStorage.removeItem(STORAGE_SECRETS_SESSION_KEY);
      } catch {
        // ignore
      }
    },
  };
}

interface StorageStoreState extends StorageConfig {
  savedAccounts: SavedAccountProfile[];
  activeAccountId: string | null;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  connectionVerified: boolean;
  isOnline: boolean;
  pendingOfflineCount: number;

  setProvider: (provider: StorageProviderType) => void;
  setOnlineStatus: (online: boolean) => void;
  setPendingOfflineCount: (count: number) => void;
  setAutoSync: (autoSync: boolean) => void;
  setRememberCredentials: (remember: boolean) => void;
  setApprovalRelayUrl: (url: string) => void;
  applyUnlockedVaultSecrets: (secrets: SecretBundle) => void;
  extractCurrentSecrets: () => SecretBundle;
  saveCurrentAccountToProfiles: (
    providerOverride?: Exclude<StorageProviderType, 'local'>,
    customLabel?: string
  ) => SavedAccountProfile | null;
  switchToAccountProfile: (accountId: string) => SavedAccountProfile | null;
  removeAccountProfile: (accountId: string) => void;
  renameAccountProfile: (accountId: string, label: string) => void;
  updateSupabaseConfig: (patch: Partial<SupabaseConfig>) => void;
  updateFirebaseConfig: (patch: Partial<FirebaseConfig>) => void;
  updateGoogleDriveConfig: (patch: Partial<GoogleDriveConfig>) => void;
  updateCustomApiConfig: (patch: Partial<CustomApiConfig>) => void;
  disconnectToLocal: () => void;
  clearAllCredentials: () => void;
  restoreConfig: (cfg: StorageConfig) => void;
  setSyncState: (
    status: SyncStatus,
    error?: string | null,
    syncedAt?: string | null
  ) => void;
  setConnectionVerified: (verified: boolean) => void;
  getConfig: () => StorageConfig;
}

export const useStorageStore = create<StorageStoreState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_CONFIG,
      savedAccounts: [],
      activeAccountId: null,
      syncStatus: 'idle',
      lastSyncedAt: null,
      lastSyncError: null,
      connectionVerified: false,
      isOnline: isNavigatorOnline(),
      pendingOfflineCount: 0,

      setProvider: (provider) =>
        set({
          provider,
          syncStatus: isNavigatorOnline() ? 'idle' : 'offline',
          lastSyncError: null,
          connectionVerified: provider === 'local',
          pendingOfflineCount: getOfflinePendingCount(provider),
        }),

      setOnlineStatus: (isOnline) =>
        set((s) => ({
          isOnline,
          syncStatus: !isOnline
            ? 'offline'
            : s.syncStatus === 'offline'
            ? 'idle'
            : s.syncStatus,
        })),

      setPendingOfflineCount: (pendingOfflineCount) =>
        set({ pendingOfflineCount: Math.max(0, pendingOfflineCount) }),

      setAutoSync: (autoSync) => set({ autoSync }),

      setRememberCredentials: (rememberCredentials) => set({ rememberCredentials }),

      setApprovalRelayUrl: (approvalRelayUrl) => set({ approvalRelayUrl }),

      applyUnlockedVaultSecrets: (secrets) =>
        set((s) =>
          mergeSecrets(
            {
              ...s.getConfig(),
              savedAccounts: s.savedAccounts,
              activeAccountId: s.activeAccountId,
            },
            secrets
          )
        ),

      extractCurrentSecrets: () => {
        const s = get();
        return extractSecrets({
          ...s.getConfig(),
          savedAccounts: s.savedAccounts,
          activeAccountId: s.activeAccountId,
        });
      },

      saveCurrentAccountToProfiles: (providerOverride, customLabel) => {
        const s = get();
        const targetProvider =
          providerOverride ?? (s.provider !== 'local' ? s.provider : undefined);
        if (!targetProvider) return null;
        if (!hasMinimalProviderCreds(targetProvider, s)) return null;

        const fp = getAccountFingerprint(targetProvider, s);
        const existing = s.savedAccounts.find((a) => profileFingerprint(a) === fp);
        const profile = buildProfileFromConfig(targetProvider, s, existing, customLabel);
        const nextList = existing
          ? s.savedAccounts.map((a) => (a.id === existing.id ? profile : a))
          : [profile, ...s.savedAccounts];

        set({
          savedAccounts: nextList,
          activeAccountId: profile.id,
        });
        return profile;
      },

      switchToAccountProfile: (accountId) => {
        const s = get();
        // Auto-preserve currently active account before switching!
        if (s.provider !== 'local' && hasMinimalProviderCreds(s.provider, s)) {
          s.saveCurrentAccountToProfiles(s.provider);
        }
        const latest = get();
        const target = latest.savedAccounts.find((a) => a.id === accountId);
        if (!target) return null;

        const now = new Date().toISOString();
        const updatedList = latest.savedAccounts.map((a) =>
          a.id === accountId ? { ...a, lastUsedAt: now } : a
        );

        set({
          savedAccounts: updatedList,
          activeAccountId: target.id,
          provider: target.provider,
          ...(target.supabase ? { supabase: { ...target.supabase } } : {}),
          ...(target.firebase ? { firebase: { ...target.firebase } } : {}),
          ...(target.gdrive ? { gdrive: { ...target.gdrive } } : {}),
          ...(target.customApi ? { customApi: { ...target.customApi } } : {}),
          syncStatus: 'idle',
          lastSyncError: null,
          connectionVerified: false,
        });
        return target;
      },

      removeAccountProfile: (accountId) =>
        set((s) => {
          const remaining = s.savedAccounts.filter((a) => a.id !== accountId);
          const removingActive = s.activeAccountId === accountId;
          return {
            savedAccounts: remaining,
            activeAccountId: removingActive ? null : s.activeAccountId,
            ...(removingActive
              ? {
                  provider: 'local' as const,
                  syncStatus: 'idle' as const,
                  lastSyncError: null,
                  connectionVerified: false,
                }
              : {}),
          };
        }),

      renameAccountProfile: (accountId, label) =>
        set((s) => ({
          savedAccounts: s.savedAccounts.map((a) =>
            a.id === accountId && label.trim() ? { ...a, label: label.trim() } : a
          ),
        })),

      updateSupabaseConfig: (patch) =>
        set((s) => ({
          supabase: { ...s.supabase, ...patch },
          connectionVerified: false,
        })),

      updateFirebaseConfig: (patch) =>
        set((s) => ({
          firebase: { ...s.firebase, ...patch },
          connectionVerified: false,
        })),

      updateGoogleDriveConfig: (patch) =>
        set((s) => ({
          gdrive: { ...s.gdrive, ...patch },
          connectionVerified: false,
        })),

      updateCustomApiConfig: (patch) =>
        set((s) => ({
          customApi: { ...s.customApi, ...patch },
          connectionVerified: false,
        })),

      disconnectToLocal: () =>
        set({
          provider: 'local',
          syncStatus: 'idle',
          lastSyncError: null,
          connectionVerified: false,
        }),

      clearAllCredentials: () => {
        if (typeof window !== 'undefined') {
          try {
            window.sessionStorage.removeItem(STORAGE_SECRETS_SESSION_KEY);
          } catch {
            // ignore
          }
        }
        set((s) => ({
          ...stripSecrets({
            ...s.getConfig(),
            savedAccounts: [],
            activeAccountId: null,
          }),
          savedAccounts: [],
          activeAccountId: null,
          provider: 'local',
          syncStatus: 'idle',
          lastSyncError: null,
          lastSyncedAt: null,
          connectionVerified: false,
        }));
      },

      restoreConfig: (cfg) =>
        set({
          provider: cfg.provider,
          autoSync: cfg.autoSync,
          rememberCredentials: cfg.rememberCredentials,
          approvalRelayUrl: cfg.approvalRelayUrl ?? '',
          supabase: { ...cfg.supabase },
          firebase: { ...cfg.firebase },
          gdrive: { ...cfg.gdrive },
          customApi: { ...cfg.customApi },
        }),

      setSyncState: (status, error = null, syncedAt) =>
        set((s) => ({
          syncStatus: status,
          lastSyncError: error ?? null,
          ...(syncedAt !== undefined ? { lastSyncedAt: syncedAt } : {}),
          ...(status === 'synced' ? { lastSyncedAt: syncedAt ?? new Date().toISOString() } : {}),
          ...(status === 'synced' ? { connectionVerified: true } : { connectionVerified: s.connectionVerified }),
        })),

      setConnectionVerified: (connectionVerified) => set({ connectionVerified }),

      getConfig: () => {
        const s = get();
        return {
          provider: s.provider,
          autoSync: s.autoSync,
          rememberCredentials: s.rememberCredentials,
          approvalRelayUrl: s.approvalRelayUrl ?? '',
          supabase: s.supabase,
          firebase: s.firebase,
          gdrive: s.gdrive,
          customApi: s.customApi,
        };
      },
    }),
    {
      name: STORAGE_CONFIG_KEY,
      storage: createCredentialAwareStorage(),
      partialize: (s): PersistedStorageSlice => ({
        provider: s.provider,
        autoSync: s.autoSync,
        rememberCredentials: s.rememberCredentials,
        approvalRelayUrl: s.approvalRelayUrl ?? '',
        supabase: s.supabase,
        firebase: s.firebase,
        gdrive: s.gdrive,
        customApi: s.customApi,
        savedAccounts: s.savedAccounts,
        activeAccountId: s.activeAccountId,
      }),
    }
  )
);
