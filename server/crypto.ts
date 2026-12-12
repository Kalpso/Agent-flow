import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import * as OTPAuth from 'otpauth';

// 32-byte key for AES-256-GCM encryption
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'agentflow_secret_key_32_bytes!!';
// Secret pepper for HMAC-SHA256 blind indexing of phone numbers
const PHONE_PEPPER = process.env.PHONE_PEPPER || 'agentflow_kenya_phone_blind_pepper_2026';

/**
 * Validates and normalizes Kenyan phone numbers to canonical E.164 (+2547XXXXXXXX or +2541XXXXXXXX)
 * Accepts: 07XXXXXXXX, 01XXXXXXXX, 2547XXXXXXXX, 2541XXXXXXXX, +254...
 */
export function normalizeKenyanPhone(input: string): {
  isValid: boolean;
  canonical?: string;
  formatted?: string;
  carrier?: 'Safaricom' | 'Airtel' | 'Telkom' | 'Other';
  error?: string;
} {
  if (!input || typeof input !== 'string') {
    return { isValid: false, error: 'Phone number is required' };
  }

  // Strip whitespace, hyphens, brackets
  const cleaned = input.replace(/[\s\-\(\)\.]/g, '');

  if (/[^\d+]/.test(cleaned)) {
    return { isValid: false, error: 'Phone number must only contain digits and optional leading +' };
  }

  // Regex according to Section 4.1: ^(?:\+?254|0)([17]\d{8})$
  const match = cleaned.match(/^(?:\+?254|0)([17]\d{8})$/);

  if (!match) {
    if (cleaned.length < 9) {
      return { isValid: false, error: 'Phone number is too short (must be 9-12 digits)' };
    }
    if (cleaned.length > 13) {
      return { isValid: false, error: 'Phone number is too long' };
    }
    return {
      isValid: false,
      error: 'Invalid Kenyan phone number format. Must start with 07, 01, 2547, or 2541 followed by 8 digits',
    };
  }

  const core = match[1]; // e.g. 712345678 or 112345678
  const canonical = `+254${core}`;
  const formatted = `0${core.slice(0, 3)} ${core.slice(3, 6)} ${core.slice(6)}`;

  // Determine Kenyan Mobile Carrier by prefix
  let carrier: 'Safaricom' | 'Airtel' | 'Telkom' | 'Other' = 'Other';
  const prefix = core.slice(0, 2);
  const prefix3 = core.slice(0, 3);

  // Safaricom prefixes: 70, 71, 72, 79, 740-743, 745-748, 757-759, 768-769, 110-115
  if (['70', '71', '72', '79'].includes(prefix) || ['110', '111', '112', '113', '114', '115'].includes(prefix3) || ['740', '741', '742', '743', '745', '746', '747', '748', '757', '758', '759', '768', '769'].includes(prefix3)) {
    carrier = 'Safaricom';
  } else if (['73', '75', '78'].includes(prefix) || ['100', '101', '102', '103', '104', '105', '106'].includes(prefix3)) {
    carrier = 'Airtel';
  } else if (['77'].includes(prefix)) {
    carrier = 'Telkom';
  }

  return {
    isValid: true,
    canonical,
    formatted,
    carrier,
  };
}

/**
 * Masks a canonical phone number for display (e.g. +254 712 *** 678 or 0712 *** 678)
 */
export function maskPhoneNumber(phone: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 9) {
    const local = digits.startsWith('254') ? `0${digits.slice(3)}` : digits;
    if (local.length >= 10) {
      return `${local.slice(0, 4)} *** ${local.slice(-3)}`;
    }
  }
  return '*** *** ***';
}

/**
 * Computes blind index HMAC-SHA256 for a canonical phone number using a server-side pepper
 */
export function hashPhoneHMAC(canonicalPhone: string): string {
  return crypto.createHmac('sha256', PHONE_PEPPER).update(canonicalPhone).digest('hex');
}

/**
 * Encrypts phone number with AES-256-GCM
 */
export function encryptPhone(canonicalPhone: string): { ciphertext: string; iv: string; tag: string } {
  const iv = crypto.randomBytes(12);
  const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  let encrypted = cipher.update(canonicalPhone, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag().toString('hex');
  return {
    ciphertext: encrypted,
    iv: iv.toString('hex'),
    tag,
  };
}

/**
 * Decrypts phone number with AES-256-GCM
 */
export function decryptPhone(encrypted: { ciphertext: string; iv: string; tag: string } | string): string {
  try {
    let payload: { ciphertext: string; iv: string; tag: string };
    if (typeof encrypted === 'string') {
      payload = JSON.parse(encrypted);
    } else {
      payload = encrypted;
    }
    const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));
    let decrypted = decipher.update(payload.ciphertext, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    return 'Decryption Error';
  }
}

/**
 * Password hashing with bcryptjs (work factor 12)
 */
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export function hashPasswordSync(plain: string): string {
  return bcrypt.hashSync(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Generates TOTP Secret and URI for 2FA
 */
export function generateTotpSecret(username: string): { secret: string; uri: string } {
  const totp = new OTPAuth.TOTP({
    issuer: 'AGENTFLOW',
    label: username,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  });
  return {
    secret: totp.secret.base32,
    uri: totp.toString(),
  };
}

/**
 * Validates a TOTP code against a secret
 */
export function verifyTotpCode(secret: string, token: string): boolean {
  const totp = new OTPAuth.TOTP({
    issuer: 'AGENTFLOW',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
  const delta = totp.validate({ token, window: 1 });
  return delta !== null;
}

/**
 * Formula injection prevention for CSV exports
 * Prefix cells beginning with =, +, -, @ with a single quote
 */
export function sanitizeCsvField(field: unknown): string {
  if (field === null || field === undefined) return '';
  let str = String(field);
  if (/^[=\+\-@]/.test(str)) {
    str = `'${str}`;
  }
  // Escape quotes
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
