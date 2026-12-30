/**
 * Native Cloudflare Worker Web Push Implementation (Zero Dependencies)
 * - RFC 8292 VAPID Authentication (ES256 / P-256)
 * - RFC 8291 Content Encryption (aes128gcm)
 * Uses standard Web Crypto API (crypto.subtle).
 */

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
}

const textEncoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function hkdfDerive(
  ikmBytes: Uint8Array,
  saltBytes: Uint8Array,
  infoBytes: Uint8Array,
  lengthBytes: number
): Promise<Uint8Array> {
  const ikmKey = await crypto.subtle.importKey('raw', ikmBytes, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: infoBytes,
    },
    ikmKey,
    lengthBytes * 8
  );
  return new Uint8Array(bits);
}

/**
 * Encrypt a Web Push payload according to RFC 8291 (aes128gcm).
 */
export async function encryptWebPushPayload(
  payloadText: string,
  p256dhBase64Url: string,
  authBase64Url: string
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(p256dhBase64Url);
  const authSecretBytes = base64UrlDecode(authBase64Url);

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )) as CryptoKeyPair;

  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicKey },
      asKeyPair.privateKey,
      256
    )
  );

  // IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_public || as_public, 32)
  const keyInfo = concatBytes(textEncoder.encode('WebPush: info\0'), uaPublicBytes, asPublicBytes);
  const ikm = await hkdfDerive(ecdhSecret, authSecretBytes, keyInfo, 32);

  // Random 16-byte salt for content encryption
  const salt = crypto.getRandomValues(new Uint8Array(16));

  // CEK (16 bytes) and Nonce (12 bytes)
  const cekBytes = await hkdfDerive(ikm, salt, textEncoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonceBytes = await hkdfDerive(ikm, salt, textEncoder.encode('Content-Encoding: nonce\0'), 12);

  const cekKey = await crypto.subtle.importKey('raw', cekBytes, { name: 'AES-GCM' }, false, ['encrypt']);

  // Plaintext + RFC 8188 last-record delimiter (0x02)
  const plaintext = concatBytes(textEncoder.encode(payloadText), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonceBytes }, cekKey, plaintext)
  );

  // RFC 8291 Header: salt (16) || rs=4096 (4 BE) || idlen=65 (1) || as_public (65)
  const rsBytes = new Uint8Array([0x00, 0x00, 0x10, 0x00]); // 4096
  const idLenBytes = new Uint8Array([asPublicBytes.length]);
  return concatBytes(salt, rsBytes, idLenBytes, asPublicBytes, ciphertext);
}

/**
 * Create a VAPID JWT (ES256) signed with the VAPID P-256 private JWK.
 */
export async function createVapidJwt(
  audienceOrigin: string,
  subject: string,
  vapidPrivateJwkJson: string
): Promise<string> {
  const jwk = JSON.parse(vapidPrivateJwkJson);
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const header = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60; // 12 hours
  const payload = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ aud: audienceOrigin, exp, sub: subject }))
  );

  const unsignedToken = `${header}.${payload}`;
  const sigBytes = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privateKey,
      textEncoder.encode(unsignedToken)
    )
  );

  return `${unsignedToken}.${base64UrlEncode(sigBytes)}`;
}

/**
 * Send a Web Push message to a single subscription endpoint.
 * Returns { ok, status, expired } so caller can prune 404/410 subscriptions.
 */
export async function sendWebPush(
  sub: PushSubscriptionRecord,
  payload: WebPushPayload,
  vapidPublicKey: string,
  vapidPrivateJwkJson: string,
  subject = 'mailto:cnweng.hr@gmail.com'
): Promise<{ ok: boolean; status: number; expired: boolean }> {
  try {
    const endpointUrl = new URL(sub.endpoint);
    const audience = `${endpointUrl.protocol}//${endpointUrl.host}`;

    const [jwt, encryptedBody] = await Promise.all([
      createVapidJwt(audience, subject, vapidPrivateJwkJson),
      encryptWebPushPayload(JSON.stringify(payload), sub.p256dh, sub.auth),
    ]);

    const res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${jwt}, k=${vapidPublicKey}`,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'high',
      },
      body: encryptedBody,
    });

    return {
      ok: res.ok,
      status: res.status,
      expired: res.status === 404 || res.status === 410,
    };
  } catch {
    return { ok: false, status: 0, expired: false };
  }
}
