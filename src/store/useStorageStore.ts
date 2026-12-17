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
  StorageConfig,
  StorageProviderType,
  SupabaseConfig,
  SyncStatus,
} from '../types/storage';

const STORAGE_CONFIG_KEY = 'mizwork-storage-config-v1';
const STORAGE_SECRETS_SESSION_KEY = 'mizwork-storage-secrets-session-v1';

interface SecretBundle {
  supabase?: { anonKey?: string; ownerSecret?: string };
  firebase?: { authToken?: string; ownerSecret?: string };
  gdrive?: { apiKey?: string; accessToken?: string; tokenExpiresAt?: string };
  customApi?: { apiKey?: string };
}

type PersistedStorageSlice = StorageConfig;

const DEFAULT_CONFIG: StorageConfig = {
  provider: 'local',
  autoSync: true,
  rememberCredentials: true,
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
  };
}

function extractSecrets(cfg: PersistedStorageSlice): SecretBundle {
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
        if (cfg.rememberCredentials) {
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
          try {
            window.sessionStorage.setItem(
              STORAGE_SECRETS_SESSION_KEY,
              JSON.stringify(extractSecrets(cfg))
            );
          } catch {
            // ignore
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
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  connectionVerified: boolean;

  setProvider: (provider: StorageProviderType) => void;
  setAutoSync: (autoSync: boolean) => void;
  setRememberCredentials: (remember: boolean) => void;
  updateSupabaseConfig: (patch: Partial<SupabaseConfig>) => void;
  updateFirebaseConfig: (patch: Partial<FirebaseConfig>) => void;
  updateGoogleDriveConfig: (patch: Partial<GoogleDriveConfig>) => void;
  updateCustomApiConfig: (patch: Partial<CustomApiConfig>) => void;
  disconnectToLocal: () => void;
  clearAllCredentials: () => void;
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
      syncStatus: 'idle',
      lastSyncedAt: null,
      lastSyncError: null,
      connectionVerified: false,

      setProvider: (provider) =>
        set({
          provider,
          syncStatus: 'idle',
          lastSyncError: null,
          connectionVerified: provider === 'local',
        }),

      setAutoSync: (autoSync) => set({ autoSync }),

      setRememberCredentials: (rememberCredentials) => set({ rememberCredentials }),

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
          ...stripSecrets(s.getConfig()),
          provider: 'local',
          syncStatus: 'idle',
          lastSyncError: null,
          lastSyncedAt: null,
          connectionVerified: false,
        }));
      },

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
        supabase: s.supabase,
        firebase: s.firebase,
        gdrive: s.gdrive,
        customApi: s.customApi,
      }),
    }
  )
);
