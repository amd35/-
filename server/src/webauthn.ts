import crypto from 'node:crypto';

/**
 * «الدخول ببصمة الإصبع» — real WebAuthn (passkey) verification.
 *
 * The device's secure authenticator (Android fingerprint, Windows Hello, Touch ID)
 * creates a key pair; only the **public** key is stored here. The fingerprint itself
 * never leaves the phone — the server only ever sees a signature over a challenge.
 * No dependency is used: a tiny CBOR reader plus Node's crypto is enough for the
 * ES256/RS256 assertions every platform authenticator produces.
 */

const CHALLENGE_TTL_MS = 120_000;

interface PendingChallenge {
  challenge: string;
  kind: 'register' | 'login';
  userId: string | null;
  rpId: string;
  expires: number;
}

/** In-flight ceremonies, one per attempt. Nothing is kept after it is used. */
const pending = new Map<string, PendingChallenge>();

function sweep(): void {
  const now = Date.now();
  for (const [key, value] of pending) if (value.expires < now) pending.delete(key);
}

export function startChallenge(input: {
  kind: 'register' | 'login';
  userId: string | null;
  rpId: string;
}): { flowId: string; challenge: string } {
  sweep();
  const flowId = crypto.randomBytes(18).toString('base64url');
  const challenge = crypto.randomBytes(32).toString('base64url');
  pending.set(flowId, {
    challenge,
    kind: input.kind,
    userId: input.userId,
    rpId: input.rpId,
    expires: Date.now() + CHALLENGE_TTL_MS,
  });
  return { flowId, challenge };
}

export function takeChallenge(flowId: string, kind: 'register' | 'login'): PendingChallenge {
  const found = pending.get(flowId);
  pending.delete(flowId);
  if (!found || found.expires < Date.now() || found.kind !== kind) {
    throw new Error('challenge_expired');
  }
  return found;
}

export function b64url(value: Buffer | Uint8Array): string {
  return Buffer.from(value).toString('base64url');
}

export function fromB64url(value: string): Buffer {
  return Buffer.from(String(value), 'base64url');
}

function sha256(value: string | Buffer): Buffer {
  return crypto.createHash('sha256').update(value).digest();
}

/** Minimal CBOR (RFC 8949) reader: maps, arrays, ints, byte/text strings, tags. */
function cborDecode(buffer: Buffer): unknown {
  const state = { offset: 0 };

  const readLength = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) return buffer[state.offset++];
    if (info === 25) {
      const value = buffer.readUInt16BE(state.offset);
      state.offset += 2;
      return value;
    }
    if (info === 26) {
      const value = buffer.readUInt32BE(state.offset);
      state.offset += 4;
      return value;
    }
    if (info === 27) {
      const high = buffer.readUInt32BE(state.offset);
      const low = buffer.readUInt32BE(state.offset + 4);
      state.offset += 8;
      return high * 2 ** 32 + low;
    }
    throw new Error('cbor: unsupported length');
  };

  const item = (): unknown => {
    const first = buffer[state.offset++];
    const major = first >> 5;
    const info = first & 0x1f;
    if (major === 7) {
      if (info === 21) return true;
      return null;
    }
    const length = readLength(info);
    switch (major) {
      case 0:
        return length;
      case 1:
        return -1 - length;
      case 2: {
        const bytes = Buffer.from(buffer.subarray(state.offset, state.offset + length));
        state.offset += length;
        return bytes;
      }
      case 3: {
        const text = buffer.subarray(state.offset, state.offset + length).toString('utf8');
        state.offset += length;
        return text;
      }
      case 4: {
        const list: unknown[] = [];
        for (let index = 0; index < length; index += 1) list.push(item());
        return list;
      }
      case 5: {
        const map = new Map<unknown, unknown>();
        for (let index = 0; index < length; index += 1) {
          const key = item();
          map.set(key, item());
        }
        return map;
      }
      default: {
        // Tag: skip it and read the tagged value.
        item();
        return item();
      }
    }
  };

  return item();
}

/** COSE (RFC 8152) public key → Node KeyObject. ES256 and RS256 are supported. */
function coseToKey(publicKey: Buffer): crypto.KeyObject {
  const cose = cborDecode(publicKey);
  if (!(cose instanceof Map)) throw new Error('invalid_public_key');
  const kty = cose.get(1);
  if (kty === 2) {
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y)) throw new Error('invalid_public_key');
    const jwk: crypto.JsonWebKey = { kty: 'EC', crv: 'P-256', x: b64url(x), y: b64url(y) };
    return crypto.createPublicKey({ key: jwk, format: 'jwk' });
  }
  if (kty === 3) {
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) throw new Error('invalid_public_key');
    const jwk: crypto.JsonWebKey = { kty: 'RSA', n: b64url(n), e: b64url(e) };
    return crypto.createPublicKey({ key: jwk, format: 'jwk' });
  }
  throw new Error('unsupported_key');
}

function parseClientData(
  raw: Buffer,
  type: 'webauthn.create' | 'webauthn.get',
  expectedChallenge: string,
  origins: string[]
): { origin: string } {
  let parsed: { type?: string; challenge?: string; origin?: string };
  try {
    parsed = JSON.parse(raw.toString('utf8')) as typeof parsed;
  } catch {
    throw new Error('invalid_client_data');
  }
  if (parsed.type !== type) throw new Error('invalid_client_data');
  if (parsed.challenge !== expectedChallenge) throw new Error('challenge_mismatch');
  const origin = String(parsed.origin || '');
  if (!origins.includes(origin)) throw new Error('origin_mismatch');
  return { origin };
}

export interface RegistrationResult {
  credentialId: string;
  publicKey: Buffer;
  counter: number;
}

/** Checks a `navigator.credentials.create()` answer and returns the stored public key. */
export function verifyRegistration(input: {
  attestationObject: Buffer;
  clientDataJSON: Buffer;
  expectedChallenge: string;
  rpId: string;
  origins: string[];
}): RegistrationResult {
  parseClientData(input.clientDataJSON, 'webauthn.create', input.expectedChallenge, input.origins);
  const attestation = cborDecode(input.attestationObject);
  if (!(attestation instanceof Map)) throw new Error('invalid_attestation');
  const authData = attestation.get('authData');
  if (!Buffer.isBuffer(authData) || authData.length < 55) throw new Error('invalid_authenticator_data');
  if (!authData.subarray(0, 32).equals(sha256(input.rpId))) throw new Error('rp_id_mismatch');
  const flags = authData[32];
  if (!(flags & 0x01)) throw new Error('user_not_present');
  if (!(flags & 0x40)) throw new Error('missing_credential');
  const counter = authData.readUInt32BE(33);
  let offset = 37 + 16; // rpIdHash + flags + counter + AAGUID
  const credentialLength = authData.readUInt16BE(offset);
  offset += 2;
  const credentialId = authData.subarray(offset, offset + credentialLength);
  offset += credentialLength;
  const publicKey = Buffer.from(authData.subarray(offset));
  coseToKey(publicKey);
  return { credentialId: b64url(credentialId), publicKey, counter };
}

/** Checks a `navigator.credentials.get()` answer; returns the new signature counter. */
export function verifyAssertion(input: {
  clientDataJSON: Buffer;
  authenticatorData: Buffer;
  signature: Buffer;
  publicKey: Buffer;
  expectedChallenge: string;
  rpId: string;
  origins: string[];
  previousCounter: number;
}): number {
  parseClientData(input.clientDataJSON, 'webauthn.get', input.expectedChallenge, input.origins);
  const authData = input.authenticatorData;
  if (authData.length < 37) throw new Error('invalid_authenticator_data');
  if (!authData.subarray(0, 32).equals(sha256(input.rpId))) throw new Error('rp_id_mismatch');
  const flags = authData[32];
  if (!(flags & 0x01)) throw new Error('user_not_present');
  const counter = authData.readUInt32BE(33);
  const signed = Buffer.concat([authData, sha256(input.clientDataJSON)]);
  const ok = crypto.verify('sha256', signed, coseToKey(input.publicKey), input.signature);
  if (!ok) throw new Error('bad_signature');
  // A platform authenticator that keeps a counter must always move it forward.
  if (counter !== 0 && counter <= input.previousCounter) throw new Error('counter_replay');
  return counter;
}
