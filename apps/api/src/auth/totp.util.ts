import crypto from "node:crypto";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";

const TOTP_ISSUER = "Crescent";
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1;

function deriveAes256Key(rawKey: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, "hex");
  }
  return crypto.createHash("sha256").update(rawKey, "utf8").digest();
}

export function encryptTotpSecret(secretBase32: string, rawKey: string): string {
  const key = deriveAes256Key(rawKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(secretBase32, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${authTag.toString("base64")}:${ciphertext.toString("base64")}`;
}

export function decryptTotpSecret(encryptedPayload: string, rawKey: string): string {
  const parts = encryptedPayload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted TOTP secret format");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveAes256Key(rawKey);
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(dataB64, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString("utf8");
}

export async function generateTotpProvisioning(email: string): Promise<{
  secretBase32: string;
  otpauthUri: string;
  qrCodeDataUrl: string;
}> {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: email,
    algorithm: "SHA1",
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret,
  });
  const otpauthUri = totp.toString();
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 2,
  });
  return {
    secretBase32: secret.base32,
    otpauthUri,
    qrCodeDataUrl,
  };
}

export function verifyTotpCode(params: {
  secretBase32: string;
  code: string;
  lastUsedStep: number | null;
  nowMs?: number;
}): { valid: true; matchedStep: number } | { valid: false } {
  const normalized = params.code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false };
  }
  const nowMs = params.nowMs ?? Date.now();
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    algorithm: "SHA1",
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret: OTPAuth.Secret.fromBase32(params.secretBase32),
  });

  const delta = totp.validate({
    token: normalized,
    window: TOTP_WINDOW,
    timestamp: nowMs,
  });
  if (delta === null) {
    return { valid: false };
  }

  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  const matchedStep = currentStep + delta;

  if (params.lastUsedStep !== null && matchedStep <= params.lastUsedStep) {
    return { valid: false };
  }

  return { valid: true, matchedStep };
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  return codes;
}

export function hashRecoveryCode(userId: string, code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return crypto
    .createHash("sha256")
    .update(`${userId}:${normalized}`, "utf8")
    .digest("hex");
}
