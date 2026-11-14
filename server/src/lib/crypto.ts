import crypto from "node:crypto";

const PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

const rootSecret = () => {
    const secret = process.env.ENCRYPTION_KEY;
    if (!secret) throw new Error("ENCRYPTION_KEY must be set");
    return secret;
};

/** Derives a purpose-bound 256-bit key from the root secret. */
export const deriveKey = (purpose: string) => Buffer.from(crypto.hkdfSync("sha256", rootSecret(), "shiplet", purpose, 32));

/** Encrypts a secret for storage at rest (AES-256-GCM). */
export function encrypt(plain: string): string {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, deriveKey("encryption"), iv);
    const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();

    return PREFIX + Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

/** Decrypts a value produced by `encrypt`. Plain (legacy, unencrypted) values are returned unchanged. */
export function decrypt(value: string): string {
    if (!value.startsWith(PREFIX)) return value;

    const data = Buffer.from(value.slice(PREFIX.length), "base64url");
    const iv = data.subarray(0, IV_LENGTH);
    const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const encrypted = data.subarray(IV_LENGTH + TAG_LENGTH);

    const decipher = crypto.createDecipheriv(ALGORITHM, deriveKey("encryption"), iv);
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export const encryptNullable = (value: string | null | undefined) => (value ? encrypt(value) : null);
export const decryptNullable = (value: string | null | undefined) => (value ? decrypt(value) : null);
