// PIN / password hashing: PBKDF2-SHA256 with a per-user random salt and a server-side pepper.
// Format stored in Excel:  pbkdf2$<iterations>$<saltB64url>$<hashB64url>
//
// Why a pepper: 4–6 digit PINs are trivially brute-forced from a hash alone. The pepper is an HMAC key
// that exists only as a Worker secret, so hashes leaked from the workbook cannot be cracked without it.
// Iterations are kept modest so login fits the Workers free-plan CPU budget; the format stores the count,
// so it can be raised later without breaking existing hashes.

export const DEFAULT_ITERATIONS = 10_000;
const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pepperKey(secret: string, pepper: string): Promise<CryptoKey> {
  const hk = await crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const peppered = new Uint8Array(await crypto.subtle.sign('HMAC', hk, enc.encode(secret)));
  return crypto.subtle.importKey('raw', peppered, 'PBKDF2', false, ['deriveBits']);
}

async function derive(secret: string, pepper: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await pepperKey(secret, pepper);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashSecret(secret: string, pepper: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  if (!pepper) throw new Error('PIN_PEPPER is not configured');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(secret, pepper, salt, iterations);
  return `pbkdf2$${iterations}$${b64url(salt)}$${b64url(hash)}`;
}

export async function verifySecret(secret: string, stored: string, pepper: string): Promise<boolean> {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2' || !pepper) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 1_000_000) return false;
  const expected = fromB64url(parts[3]);
  const actual = await derive(secret, pepper, fromB64url(parts[2]), iterations);
  if (expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function randomPin(length = 6): string {
  const values = crypto.getRandomValues(new Uint32Array(length));
  let pin = '';
  for (const v of values) pin += String(v % 10);
  return pin;
}
