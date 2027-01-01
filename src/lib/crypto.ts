import crypto from "crypto";

const ENC_PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // GCM önerilen IV uzunluğu

let cachedKey: Buffer | null | undefined = undefined;

function getEncryptionKey(): Buffer | null {
  if (cachedKey !== undefined) return cachedKey;

  const raw = process.env.DATA_ENCRYPTION_KEY?.trim() || "";
  if (!raw) {
    cachedKey = null;
    return null;
  }

  // 64 hex karakter = doğrudan 32 byte anahtar
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    cachedKey = Buffer.from(raw, "hex");
    return cachedKey;
  }

  // Base64 olarak 32 byte anahtar mı?
  try {
    const asB64 = Buffer.from(raw, "base64");
    if (asB64.length === 32) {
      cachedKey = asB64;
      return cachedKey;
    }
  } catch {
    // Passphrase türetmeye düş
  }

  // Diğer durumlarda SHA-256 ile 32 byte anahtar türet
  cachedKey = crypto.createHash("sha256").update(raw, "utf8").digest();
  return cachedKey;
}

export function isEncryptionEnabled(): boolean {
  return getEncryptionKey() !== null;
}

export function encryptText(plain: string): string {
  if (!plain) return plain;
  if (plain.startsWith(ENC_PREFIX)) return plain;

  const key = getEncryptionKey();
  if (!key) return plain;

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${ENC_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptText(value: string): string {
  if (!value || !value.startsWith(ENC_PREFIX)) return value;

  const key = getEncryptionKey();
  if (!key) {
    throw new Error(
      "DATA_ENCRYPTION_KEY tanımlı olmadığı için şifreli veri çözülemedi."
    );
  }

  const rest = value.slice(ENC_PREFIX.length);
  const parts = rest.split(":");
  if (parts.length !== 3) {
    throw new Error("Geçersiz şifreli veri formatı.");
  }

  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(dataB64, "base64");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function encryptNullableText(value: string | null | undefined): string | null {
  if (!value) return null;
  return encryptText(value);
}

export function decryptNullableText(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  return decryptText(value);
}

export function encryptStringArray(items: string[] | null | undefined): string[] {
  if (!Array.isArray(items)) return [];
  return items.map((s) => encryptText(String(s)));
}

export function decryptStringArray(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items.map((s) => decryptText(String(s ?? "")));
}

export function encryptJsonValue<T>(value: T): T | string {
  const key = getEncryptionKey();
  if (!key) return value;
  return encryptText(JSON.stringify(value));
}

export function decryptJsonValue<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    if (value.startsWith(ENC_PREFIX)) {
      const jsonStr = decryptText(value);
      return JSON.parse(jsonStr) as T;
    }
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}
