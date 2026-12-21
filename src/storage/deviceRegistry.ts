import type { DeviceSessionRecord, StorageConfig } from '../types/storage';
import { generateSecureToken } from '../utils/crypto';
import { detectDeviceDescriptor } from './deviceApproval';
import { getStorageAdapter, isProviderConfigured } from './storageManager';

const LOCAL_DEVICE_ID_KEY = 'mizwork-local-device-id-v1';

export function getOrCreateLocalDeviceId(): string {
  if (typeof window === 'undefined') return 'mizdev-server';
  try {
    const existing = window.localStorage.getItem(LOCAL_DEVICE_ID_KEY);
    if (existing && existing.startsWith('mizdev_')) return existing;
    const next = `mizdev_${generateSecureToken(12)}`;
    window.localStorage.setItem(LOCAL_DEVICE_ID_KEY, next);
    return next;
  } catch {
    return `mizdev_${generateSecureToken(12)}`;
  }
}

export function buildCurrentDeviceRecord(
  provider: Exclude<StorageConfig['provider'], 'local'>
): DeviceSessionRecord {
  const now = new Date().toISOString();
  return {
    deviceId: getOrCreateLocalDeviceId(),
    deviceName: detectDeviceDescriptor(),
    provider,
    createdAt: now,
    lastSeenAt: now,
    revoked: false,
  };
}

/**
 * Registers or updates this device's heartbeat in the cloud registry (when supported).
 * Returns { revoked: true } if another device remotely revoked this device's session.
 */
export async function syncCurrentDeviceHeartbeat(
  config: StorageConfig
): Promise<{ revoked: boolean }> {
  if (config.provider === 'local' || !isProviderConfigured(config)) {
    return { revoked: false };
  }
  const adapter = getStorageAdapter(config.provider);
  if (!adapter?.listDevices || !adapter?.upsertDevice) {
    return { revoked: false };
  }

  try {
    const localId = getOrCreateLocalDeviceId();
    const devices = await adapter.listDevices(config);
    const mine = devices.find((d) => d.deviceId === localId);
    if (mine?.revoked) {
      return { revoked: true };
    }

    const now = new Date().toISOString();
    await adapter.upsertDevice(config, {
      deviceId: localId,
      deviceName: detectDeviceDescriptor(),
      provider: config.provider,
      createdAt: mine?.createdAt || now,
      lastSeenAt: now,
      revoked: false,
    });
    return { revoked: false };
  } catch {
    return { revoked: false };
  }
}

export async function fetchActiveDevices(
  config: StorageConfig
): Promise<{ devices: DeviceSessionRecord[]; supportsRemoteRevoke: boolean }> {
  if (config.provider === 'local' || !isProviderConfigured(config)) {
    return { devices: [], supportsRemoteRevoke: false };
  }
  const adapter = getStorageAdapter(config.provider);
  const current = buildCurrentDeviceRecord(config.provider);
  if (!adapter?.listDevices) {
    return { devices: [current], supportsRemoteRevoke: false };
  }

  try {
    const list = await adapter.listDevices(config);
    const hasCurrent = list.some((d) => d.deviceId === current.deviceId);
    return {
      devices: hasCurrent ? list : [current, ...list],
      supportsRemoteRevoke: Boolean(adapter.revokeDevice),
    };
  } catch {
    return { devices: [current], supportsRemoteRevoke: Boolean(adapter.revokeDevice) };
  }
}

export async function revokeRemoteDeviceSession(
  config: StorageConfig,
  deviceId: string
): Promise<boolean> {
  if (config.provider === 'local' || !isProviderConfigured(config)) return false;
  const adapter = getStorageAdapter(config.provider);
  if (!adapter?.revokeDevice) return false;
  await adapter.revokeDevice(config, deviceId);
  return true;
}
