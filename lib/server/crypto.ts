import crypto from 'node:crypto';
import { config } from './config';

function key(): Buffer {
  if (!config.appEncryptionKey) {
    throw new Error('APP_ENCRYPTION_KEY is not set');
  }
  return crypto.createHash('sha256').update(config.appEncryptionKey).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, encryptedB64] = payload.split(':');
  if (!ivB64 || !tagB64 || !encryptedB64) {
    throw new Error('Invalid encrypted secret payload');
  }
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(encryptedB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

/**
 * A Microsoft sign-in token as it is kept in the database: encrypted with the app's key (AES-256-GCM), marked `enc:`.
 * A token kept before this was added reads as it is and is sealed the next time it is refreshed or the person signs in.
 * Without APP_ENCRYPTION_KEY (a local setup) it is kept as it is, so sign-in never breaks on configuration.
 */
export function sealToken(token: string | null | undefined): string | null {
  if (!token) return null;
  if (!config.appEncryptionKey) return token;
  return `enc:${encryptSecret(token)}`;
}

export function openToken(stored: string | null | undefined): string | null {
  if (!stored) return null;
  return stored.startsWith('enc:') ? decryptSecret(stored.slice(4)) : stored;
}
