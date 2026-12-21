import type { StorageConfig } from '../types/storage';
import {
  decryptAesGcmJson,
  deriveEcdhAesGcmKey,
  encryptAesGcmJson,
  exportPublicKeyJwk,
  generateEcdhKeyPair,
  generateSecureToken,
  hasWebCryptoSubtle,
  importPublicKeyJwk,
  sha256Hex,
} from '../utils/crypto';
import {
  buildPayloadForProvider,
  generateDevicePin,
  type DeviceSyncPayload,
  type RemoteStorageProvider,
} from '../utils/deviceLink';

const DEFAULT_RENDEZVOUS_RELAYS = ['https://ntfy.sh'];
const APPROVAL_TTL_MS = 3 * 60 * 1000; // 3 minutes
const POLL_INTERVAL_MS = 2200;
const HKDF_INFO = 'mizwork-device-approval-v2';

function resolveRelayBases(customRelayUrl?: string): string[] {
  const bases: string[] = [];
  const trimmed = customRelayUrl?.trim().replace(/\/+$/, '');
  if (trimmed && /^https?:\/\//i.test(trimmed)) {
    bases.push(trimmed);
  }
  for (const fallback of DEFAULT_RENDEZVOUS_RELAYS) {
    if (!bases.includes(fallback)) bases.push(fallback);
  }
  return bases;
}

export const APPROVE_LINK_PREFIX = '#approve=';

interface RequestWireMessage {
  v: 2;
  type: 'request';
  reqId: string;
  pubB: JsonWebKey;
  deviceName: string;
  createdAt: string;
  expiresAt: string;
}

interface ApprovedWireMessage {
  v: 2;
  type: 'approved';
  reqId: string;
  pubA: JsonWebKey;
  iv: string;
  ct: string;
  provider: RemoteStorageProvider;
}

interface DeniedWireMessage {
  v: 2;
  type: 'denied';
  reqId: string;
}

type WireMessage = RequestWireMessage | ApprovedWireMessage | DeniedWireMessage;

export interface PendingApprovalRequest {
  approvalCode: string;
  normalizedCode: string;
  reqId: string;
  pubB: JsonWebKey;
  deviceName: string;
  createdAt: string;
  expiresAt: string;
  verificationCode: string;
}

export type ApprovalWaitResult =
  | { status: 'approved'; payload: DeviceSyncPayload }
  | { status: 'denied' }
  | { status: 'expired' }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

export interface LiveApprovalSession {
  approvalCode: string;
  verificationCode: string;
  reqId: string;
  deviceName: string;
  expiresAt: string;
  approveUrl: string;
  waitForDecision: () => Promise<ApprovalWaitResult>;
  cancel: () => void;
}

export function isApproveLinkHash(hash: string): boolean {
  return hash.startsWith(APPROVE_LINK_PREFIX) && hash.length > APPROVE_LINK_PREFIX.length;
}

export function normalizeApprovalCode(raw: string): string {
  const trimmed = raw.trim();
  const hashIdx = trimmed.indexOf(APPROVE_LINK_PREFIX);
  const candidate =
    hashIdx >= 0
      ? trimmed.slice(hashIdx + APPROVE_LINK_PREFIX.length).split(/[&\s]/)[0] ?? ''
      : trimmed;
  return candidate.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatApprovalCode(normalized: string): string {
  const clean = normalized.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (clean.length > 4) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return clean;
}

export function detectDeviceDescriptor(): string {
  if (typeof navigator === 'undefined') return 'MizWork Browser';
  const ua = navigator.userAgent || '';
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} on ${os}`;
}

async function deriveRendezvousTopic(normalizedCode: string): Promise<string> {
  const hash = await sha256Hex(`mizwork-live-pair-v2:${normalizedCode}`);
  return `mizwork-auth-${hash.slice(0, 28)}`;
}

async function computeVerificationCode(
  normalizedCode: string,
  reqId: string,
  pubX: string | undefined
): Promise<string> {
  const digest = await sha256Hex(`verify:${normalizedCode}:${reqId}:${pubX ?? ''}`);
  const num = parseInt(digest.slice(0, 8), 16) % 1_000_000;
  const padded = String(num).padStart(6, '0');
  return `${padded.slice(0, 3)} ${padded.slice(3)}`;
}

async function publishWireMessage(
  topic: string,
  msg: WireMessage,
  customRelayUrl?: string
): Promise<string> {
  const relays = resolveRelayBases(customRelayUrl);
  let lastErr = 'Could not reach approval relay.';
  for (const base of relays) {
    try {
      const res = await fetch(`${base}/${encodeURIComponent(topic)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Title': 'MizWork E2E Auth',
        },
        body: JSON.stringify(msg),
      });
      if (res.ok) return base;
      lastErr = `Relay (${base}) returned HTTP ${res.status}.`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : `Relay (${base}) unreachable.`;
    }
  }
  throw new Error(
    `${lastErr} Set a custom relay URL or use Offline QR / Sync Code / .mizkey instead.`
  );
}

async function fetchWireMessages(
  topic: string,
  customRelayUrl?: string
): Promise<WireMessage[]> {
  const relays = resolveRelayBases(customRelayUrl);
  let lastErr = 'Could not reach approval relay.';
  for (const base of relays) {
    try {
      const res = await fetch(
        `${base}/${encodeURIComponent(topic)}/json?poll=1&since=5m`,
        { method: 'GET', cache: 'no-store' }
      );
      if (!res.ok) {
        lastErr = `Relay (${base}) returned HTTP ${res.status}.`;
        continue;
      }
      const text = await res.text();
      if (!text.trim()) return [];

      const out: WireMessage[] = [];
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const envelope = JSON.parse(trimmed) as { event?: string; message?: string };
          if (envelope.event !== 'message' || typeof envelope.message !== 'string') continue;
          const inner = JSON.parse(envelope.message) as Partial<WireMessage>;
          if (inner && inner.v === 2 && typeof inner.reqId === 'string') {
            out.push(inner as WireMessage);
          }
        } catch {
          // ignore malformed lines
        }
      }
      return out;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : `Relay (${base}) unreachable.`;
    }
  }
  throw new Error(lastErr);
}

/**
 * Called by Device B (new device without any database info).
 * Generates an ephemeral ECDH P-256 keypair in memory, publishes a signed/identified request,
 * and waits for Device A (already logged-in device) to Approve or Deny.
 */
export async function startLiveApprovalSession(
  customRelayUrl?: string
): Promise<LiveApprovalSession> {
  if (!hasWebCryptoSubtle()) {
    throw new Error(
      'Live device approval requires a secure HTTPS or localhost browser context.'
    );
  }

  const keyPair = await generateEcdhKeyPair();
  const pubB = await exportPublicKeyJwk(keyPair.publicKey);
  const approvalCode = generateDevicePin(8);
  const normalizedCode = normalizeApprovalCode(approvalCode);
  const reqId = generateSecureToken(12);
  const deviceName = detectDeviceDescriptor();
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS).toISOString();
  const verificationCode = await computeVerificationCode(normalizedCode, reqId, pubB.x);
  const topic = await deriveRendezvousTopic(normalizedCode);

  const reqMsg: RequestWireMessage = {
    v: 2,
    type: 'request',
    reqId,
    pubB,
    deviceName,
    createdAt,
    expiresAt,
  };

  const activeRelay = await publishWireMessage(topic, reqMsg, customRelayUrl);

  const baseUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://mizwork.app/';
  const approveUrl = `${baseUrl}${APPROVE_LINK_PREFIX}${approvalCode}`;

  let cancelled = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    cancelled = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const waitForDecision = (): Promise<ApprovalWaitResult> =>
    new Promise((resolve) => {
      const expireMs = Date.parse(expiresAt);

      const poll = async () => {
        if (cancelled) {
          resolve({ status: 'cancelled' });
          return;
        }
        if (Date.now() > expireMs) {
          resolve({ status: 'expired' });
          return;
        }

        try {
          const messages = await fetchWireMessages(topic, activeRelay);
          for (let i = messages.length - 1; i >= 0; i -= 1) {
            const msg = messages[i];
            if (msg.reqId !== reqId) continue;
            if (msg.type === 'denied') {
              resolve({ status: 'denied' });
              return;
            }
            if (msg.type === 'approved') {
              try {
                const peerKey = await importPublicKeyJwk(msg.pubA);
                const aesKey = await deriveEcdhAesGcmKey(
                  keyPair.privateKey,
                  peerKey,
                  `${normalizedCode}:${reqId}`,
                  HKDF_INFO
                );
                const payload = await decryptAesGcmJson<DeviceSyncPayload>(
                  aesKey,
                  msg.iv,
                  msg.ct
                );
                resolve({ status: 'approved', payload });
                return;
              } catch {
                resolve({
                  status: 'error',
                  message: 'Could not decrypt approval response. Please generate a new code.',
                });
                return;
              }
            }
          }
        } catch {
          // Transient network hiccup — keep polling until expiry or cancel
        }

        if (cancelled) {
          resolve({ status: 'cancelled' });
          return;
        }
        timerId = setTimeout(() => {
          void poll();
        }, POLL_INTERVAL_MS);
      };

      timerId = setTimeout(() => {
        void poll();
      }, 1200);
    });

  return {
    approvalCode,
    verificationCode,
    reqId,
    deviceName,
    expiresAt,
    approveUrl,
    waitForDecision,
    cancel,
  };
}

/**
 * Called by Device A (already logged-in device) to look up Device B's pending login request
 * using the 8-character approval code or scanned QR URL.
 */
export async function lookupDeviceApprovalRequest(
  rawInput: string,
  customRelayUrl?: string
): Promise<{ ok: true; request: PendingApprovalRequest } | { ok: false; message: string }> {
  const normalizedCode = normalizeApprovalCode(rawInput);
  if (normalizedCode.length < 6) {
    return {
      ok: false,
      message: 'Enter the 8-character Approval Code shown on your new device (e.g., K7M9-P4X2).',
    };
  }

  try {
    const topic = await deriveRendezvousTopic(normalizedCode);
    const messages = await fetchWireMessages(topic, customRelayUrl);

    let latestReq: RequestWireMessage | null = null;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.type === 'request') {
        latestReq = m;
        break;
      }
    }

    if (!latestReq) {
      return {
        ok: false,
        message: 'No active login request found for this code. Make sure the new device is waiting.',
      };
    }

    if (Date.now() > Date.parse(latestReq.expiresAt)) {
      return {
        ok: false,
        message: 'This login request has expired. Generate a fresh code on the new device.',
      };
    }

    const alreadyDecided = messages.some(
      (m) => m.reqId === latestReq.reqId && (m.type === 'approved' || m.type === 'denied')
    );
    if (alreadyDecided) {
      return {
        ok: false,
        message: 'This login request was already processed. Generate a new code on the new device.',
      };
    }

    const verificationCode = await computeVerificationCode(
      normalizedCode,
      latestReq.reqId,
      latestReq.pubB?.x
    );

    return {
      ok: true,
      request: {
        approvalCode: formatApprovalCode(normalizedCode),
        normalizedCode,
        reqId: latestReq.reqId,
        pubB: latestReq.pubB,
        deviceName: latestReq.deviceName || 'New Device',
        createdAt: latestReq.createdAt,
        expiresAt: latestReq.expiresAt,
        verificationCode,
      },
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : 'Could not reach approval service. Check your internet connection.',
    };
  }
}

/**
 * Called by Device A when the user clicks "Approve Login".
 * Encrypts the active cloud storage credentials using ECDH P-256 + HKDF + AES-256-GCM
 * specifically for Device B's ephemeral public key.
 */
export async function approveDeviceLoginRequest(
  request: PendingApprovalRequest,
  config: StorageConfig,
  provider: RemoteStorageProvider
): Promise<void> {
  if (!hasWebCryptoSubtle()) {
    throw new Error('Approving a device requires a secure HTTPS or localhost browser context.');
  }

  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  const payload = buildPayloadForProvider(config, provider, expiresAt);

  const keyPairA = await generateEcdhKeyPair();
  const pubA = await exportPublicKeyJwk(keyPairA.publicKey);
  const peerKeyB = await importPublicKeyJwk(request.pubB);

  const aesKey = await deriveEcdhAesGcmKey(
    keyPairA.privateKey,
    peerKeyB,
    `${request.normalizedCode}:${request.reqId}`,
    HKDF_INFO
  );
  const { iv, ct } = await encryptAesGcmJson(aesKey, payload);
  const topic = await deriveRendezvousTopic(request.normalizedCode);

  const msg: ApprovedWireMessage = {
    v: 2,
    type: 'approved',
    reqId: request.reqId,
    pubA,
    iv,
    ct,
    provider,
  };

  await publishWireMessage(topic, msg, config.approvalRelayUrl);
}

/**
 * Called by Device A when the user clicks "Deny".
 */
export async function denyDeviceLoginRequest(
  request: PendingApprovalRequest,
  customRelayUrl?: string
): Promise<void> {
  const topic = await deriveRendezvousTopic(request.normalizedCode);
  const msg: DeniedWireMessage = {
    v: 2,
    type: 'denied',
    reqId: request.reqId,
  };
  await publishWireMessage(topic, msg, customRelayUrl);
}
