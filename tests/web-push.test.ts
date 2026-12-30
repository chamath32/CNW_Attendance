import { describe, it, expect } from 'vitest';
import {
  base64UrlEncode,
  base64UrlDecode,
  encryptWebPushPayload,
  createVapidJwt,
} from '../worker/web-push';

describe('Web Push Cryptography (VAPID ES256 + RFC 8291 aes128gcm)', () => {
  it('signs a valid VAPID ES256 JWT verifiable with the matching P-256 public key', async () => {
    const keyPair = (await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;

    const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
    const jwt = await createVapidJwt(
      'https://fcm.googleapis.com',
      'mailto:cnweng.hr@gmail.com',
      JSON.stringify(privateJwk)
    );

    const parts = jwt.split('.');
    expect(parts).toHaveLength(3);

    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
    expect(header).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.sub).toBe('mailto:cnweng.hr@gmail.com');

    const sigBytes = base64UrlDecode(parts[2]);
    expect(sigBytes.length).toBe(64); // IEEE P1363 raw r||s for P-256

    const verified = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      keyPair.publicKey,
      sigBytes,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    expect(verified).toBe(true);
  });

  it('encrypts a payload with RFC 8291 aes128gcm that decrypts cleanly with UA private key', async () => {
    // Simulated browser push subscription keys
    const uaKeyPair = (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    )) as CryptoKeyPair;
    const uaPublicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeyPair.publicKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));

    const original = JSON.stringify({
      title: 'HR Manager Recorded Salary Advance',
      body: 'HR Manager recorded an advance payment from your salary of Rs. 5,000.',
    });

    const encrypted = await encryptWebPushPayload(
      original,
      base64UrlEncode(uaPublicRaw),
      base64UrlEncode(authSecret)
    );

    // Parse RFC 8291 header: salt(16) || rs(4) || idlen(1) || as_public(65) || ciphertext
    const salt = encrypted.slice(0, 16);
    const idLen = encrypted[20];
    expect(idLen).toBe(65);
    const asPublicRaw = encrypted.slice(21, 21 + idLen);
    const ciphertext = encrypted.slice(21 + idLen);

    // Browser-side decryption
    const asPublicKey = await crypto.subtle.importKey(
      'raw',
      asPublicRaw,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const ecdhSecret = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'ECDH', public: asPublicKey }, uaKeyPair.privateKey, 256)
    );

    const enc = new TextEncoder();
    const keyInfo = new Uint8Array([
      ...enc.encode('WebPush: info\0'),
      ...uaPublicRaw,
      ...asPublicRaw,
    ]);
    const ikmKey = await crypto.subtle.importKey('raw', ecdhSecret, 'HKDF', false, ['deriveBits']);
    const ikm = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: keyInfo },
        ikmKey,
        256
      )
    );
    const prkKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    const cek = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('Content-Encoding: aes128gcm\0') },
        prkKey,
        128
      )
    );
    const nonce = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('Content-Encoding: nonce\0') },
        prkKey,
        96
      )
    );

    const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt']);
    const decrypted = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext)
    );

    // Last byte must be delimiter 0x02
    expect(decrypted[decrypted.length - 1]).toBe(0x02);
    const decodedText = new TextDecoder().decode(decrypted.slice(0, -1));
    expect(decodedText).toBe(original);
  });
});
