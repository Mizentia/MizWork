/**
 * Cryptographic helpers shared across live share encoding, E2E device approval,
 * passcode-encrypted share payloads, and decentralized BYOD adapters.
 * Includes a pure-TS FIPS 180-4 SHA-256 fallback so hashing works even on non-HTTPS origins.
 */

export interface EncryptedPasscodePayload {
  v: 1;
  s: string;
  iv: string;
  ct: string;
  it: number;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  const CHUNK_SIZE = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(str: string): Uint8Array {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Cryptographically secure random bytes. Fails closed if Web Crypto CSPRNG is unavailable
 * (never falls back to predictable Math.random()).
 */
export function randomBytesSecure(length: number): Uint8Array {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.getRandomValues) {
    throw new Error('Cryptographically secure random generator (crypto.getRandomValues) is unavailable.');
  }
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function generateSecureToken(byteLength = 18): string {
  return bytesToBase64Url(randomBytesSecure(byteLength));
}

export function generateOwnerSecret(): string {
  return `mzwk_${generateSecureToken(24)}`;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function constantTimeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  return constantTimeEqual(enc.encode(a), enc.encode(b));
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Pure TypeScript FIPS 180-4 SHA-256 implementation for environments without Web Crypto subtle.
 */
export function sha256HexFallback(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  const hash = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  let hex = '';
  for (let i = 0; i < 8; i += 1) {
    hex += hash[i].toString(16).padStart(8, '0');
  }
  return hex;
}

export async function sha256Hex(input: string): Promise<string> {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle?.digest) {
      const encoded = new TextEncoder().encode(input);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      return bytesToHex(new Uint8Array(digest));
    }
  } catch {
    // Fall back to pure-TS implementation if subtle fails in restricted contexts
  }
  return sha256HexFallback(input);
}

export function hasWebCryptoSubtle(): boolean {
  return Boolean(typeof globalThis !== 'undefined' && globalThis.crypto?.subtle);
}

/**
 * Generates an ephemeral ECDH P-256 keypair for end-to-end encrypted live device approval.
 * Private keys are non-extractable and stay strictly in memory.
 */
export async function generateEcdhKeyPair(): Promise<CryptoKeyPair> {
  if (!hasWebCryptoSubtle()) {
    throw new Error('Live encrypted device approval requires HTTPS or localhost (Web Crypto Subtle).');
  }
  return globalThis.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
}

export async function exportPublicKeyJwk(publicKey: CryptoKey): Promise<JsonWebKey> {
  const jwk = await globalThis.crypto.subtle.exportKey('jwk', publicKey);
  return {
    kty: jwk.kty,
    crv: jwk.crv,
    x: jwk.x,
    y: jwk.y,
  };
}

export async function importPublicKeyJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) {
    throw new Error('Invalid peer public key.');
  }
  return globalThis.crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
}

/**
 * Derives a 256-bit AES-GCM key from an ECDH P-256 shared secret using HKDF-SHA-256.
 */
export async function deriveEcdhAesGcmKey(
  privateKey: CryptoKey,
  peerPublicKey: CryptoKey,
  saltText: string,
  infoText: string
): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const sharedBits = await subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    privateKey,
    256
  );
  const hkdfBase = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const enc = new TextEncoder();
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode(saltText),
      info: enc.encode(infoText),
    },
    hkdfBase,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptAesGcmJson(
  key: CryptoKey,
  data: unknown
): Promise<{ iv: string; ct: string }> {
  const iv = randomBytesSecure(12);
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const cipher = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plain as BufferSource
  );
  return {
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(cipher)),
  };
}

export async function decryptAesGcmJson<T>(
  key: CryptoKey,
  ivB64: string,
  ctB64: string
): Promise<T> {
  const iv = base64UrlToBytes(ivB64);
  const ct = base64UrlToBytes(ctB64);
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ct as BufferSource
  );
  return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
}

const SHARE_PBKDF2_ITERATIONS = 150_000;

/**
 * Encrypts a shared project payload with AES-256-GCM using a PBKDF2-derived key from a passcode.
 * Prevents passive Network-tab / database inspection from reading passcode-protected Firebase/Drive shares.
 */
export async function encryptPayloadWithPasscode(
  payload: unknown,
  passcode: string
): Promise<EncryptedPasscodePayload | null> {
  const trimmed = passcode.trim();
  if (!trimmed || !hasWebCryptoSubtle()) return null;
  const subtle = globalThis.crypto.subtle;
  const salt = randomBytesSecure(16);
  const iv = randomBytesSecure(12);
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(trimmed),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: SHARE_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    aesKey,
    plain as BufferSource
  );
  return {
    v: 1,
    s: bytesToBase64Url(salt),
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(ct)),
    it: SHARE_PBKDF2_ITERATIONS,
  };
}

export async function decryptPayloadWithPasscode<T>(
  encrypted: EncryptedPasscodePayload,
  passcode: string
): Promise<T | null> {
  const trimmed = passcode.trim();
  if (!trimmed || !hasWebCryptoSubtle()) return null;
  try {
    const subtle = globalThis.crypto.subtle;
    const salt = base64UrlToBytes(encrypted.s);
    const iv = base64UrlToBytes(encrypted.iv);
    const ct = base64UrlToBytes(encrypted.ct);
    const iterations =
      typeof encrypted.it === 'number' && encrypted.it >= 50_000
        ? encrypted.it
        : SHARE_PBKDF2_ITERATIONS;
    const baseKey = await subtle.importKey(
      'raw',
      new TextEncoder().encode(trimmed),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const aesKey = await subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      aesKey,
      ct as BufferSource
    );
    return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
  } catch {
    return null;
  }
}
