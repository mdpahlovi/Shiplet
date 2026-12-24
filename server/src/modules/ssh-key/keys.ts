import crypto from "node:crypto";
import { utils, type ParsedKey } from "ssh2";
import { BadRequest } from "../../lib/errors";

export type SshKeyType = "ed25519" | "rsa";

const SUPPORTED_KEY_TYPES = new Set(["ssh-ed25519", "ssh-rsa", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521"]);

function encodeSshBuffer(buf: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(buf.length, 0);
    return Buffer.concat([len, buf]);
}

function encodeSshString(str: string): Buffer {
    return encodeSshBuffer(Buffer.from(str, "utf8"));
}

function ed25519ToOpenSshPrivateKey(privObj: crypto.KeyObject): string {
    const jwk = privObj.export({ format: "jwk" });
    if (!jwk.d || !jwk.x) {
        throw new BadRequest("Invalid Ed25519 private key.");
    }

    const seed = Buffer.from(jwk.d, "base64url");
    const pub = Buffer.from(jwk.x, "base64url");
    const pubBlob = Buffer.concat([encodeSshString("ssh-ed25519"), encodeSshBuffer(pub)]);

    const checkInt = crypto.randomBytes(4);
    let privSection = Buffer.concat([
        checkInt,
        checkInt,
        encodeSshString("ssh-ed25519"),
        encodeSshBuffer(pub),
        encodeSshBuffer(Buffer.concat([seed, pub])),
        encodeSshString(""),
    ]);

    const padLen = (8 - (privSection.length % 8)) % 8;
    if (padLen > 0) {
        const pad = Buffer.alloc(padLen);
        for (let i = 0; i < padLen; i++) pad[i] = i + 1;
        privSection = Buffer.concat([privSection, pad]);
    }

    const numKeys = Buffer.alloc(4);
    numKeys.writeUInt32BE(1, 0);

    const payload = Buffer.concat([
        Buffer.from("openssh-key-v1\0", "utf8"),
        encodeSshString("none"),
        encodeSshString("none"),
        encodeSshBuffer(Buffer.alloc(0)),
        numKeys,
        encodeSshBuffer(pubBlob),
        encodeSshBuffer(privSection),
    ]);

    const b64 = payload
        .toString("base64")
        .replace(/.{1,70}/g, "$&\n")
        .trimEnd();
    return `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64}\n-----END OPENSSH PRIVATE KEY-----\n`;
}

/** Converts PKCS#8 PEM keys into formats `ssh2` parses natively. */
export function normalizePrivateKey(rawPrivateKey: string): string {
    const trimmed = rawPrivateKey.trim();
    if (!trimmed.includes("BEGIN PRIVATE KEY")) {
        return trimmed;
    }

    try {
        const keyObj = crypto.createPrivateKey(trimmed);
        if (keyObj.asymmetricKeyType === "ed25519") {
            return ed25519ToOpenSshPrivateKey(keyObj);
        }
        if (keyObj.asymmetricKeyType === "rsa") {
            return keyObj.export({ type: "pkcs1", format: "pem" }).toString();
        }
        if (keyObj.asymmetricKeyType === "ec") {
            return keyObj.export({ type: "sec1", format: "pem" }).toString();
        }
    } catch {
        // Fall through and let ssh2 report a descriptive parse error.
    }

    return trimmed;
}

export function computeFingerprint(blob: Buffer): string {
    const hash = crypto.createHash("sha256").update(blob).digest("base64").replace(/=+$/, "");
    return `SHA256:${hash}`;
}

function formatOpenSshPublicKey(parsed: ParsedKey, fallbackComment?: string): { publicKey: string; fingerprint: string } {
    const blob = parsed.getPublicSSH();
    const comment = (parsed.comment || fallbackComment || "").trim();
    return {
        publicKey: `${parsed.type} ${blob.toString("base64")} ${comment}`.trimEnd(),
        fingerprint: computeFingerprint(blob),
    };
}

function unwrapParsedKey(result: ParsedKey | ParsedKey[] | Error): ParsedKey | Error {
    if (Array.isArray(result)) {
        return result[0] ?? new Error("Empty SSH key file");
    }
    return result;
}

export function parseOpenSshPublicKey(raw: string): { publicKey: string; fingerprint: string } {
    const normalized = raw.trim().replace(/\s+/g, " ");
    const parsed = unwrapParsedKey(utils.parseKey(normalized));

    if (parsed instanceof Error || parsed.isPrivateKey()) {
        throw new BadRequest("Invalid SSH public key format. Expected '<type> <base64-key> [comment]'.");
    }

    if (!SUPPORTED_KEY_TYPES.has(parsed.type)) {
        throw new BadRequest(`Unsupported SSH public key type: ${parsed.type}`);
    }

    return formatOpenSshPublicKey(parsed);
}

export function generateSshKeyPair(
    type: SshKeyType = "ed25519",
    comment = "shiplet",
): {
    publicKey: string;
    privateKey: string;
    fingerprint: string;
} {
    const trimmedComment = comment.trim() || "shiplet";
    const pair =
        type === "rsa"
            ? utils.generateKeyPairSync("rsa", { bits: 4096, comment: trimmedComment })
            : utils.generateKeyPairSync("ed25519", { comment: trimmedComment });

    const parsed = unwrapParsedKey(utils.parseKey(pair.public));
    if (parsed instanceof Error) {
        throw new BadRequest(`Failed to generate SSH keypair: ${parsed.message}`);
    }

    return {
        publicKey: pair.public.trim(),
        privateKey: pair.private,
        fingerprint: computeFingerprint(parsed.getPublicSSH()),
    };
}

export function resolveImportedKeyPair(
    rawPrivateKey: string,
    rawPublicKey?: string | null,
    comment?: string,
): { publicKey: string; privateKey: string; fingerprint: string } {
    const trimmed = rawPrivateKey.trim();
    if (trimmed.includes("BEGIN ENCRYPTED PRIVATE KEY")) {
        throw new BadRequest("Encrypted SSH private keys are not supported. Please provide an unencrypted private key.");
    }

    const privateKey = normalizePrivateKey(trimmed);
    const parsed = unwrapParsedKey(utils.parseKey(privateKey));

    if (parsed instanceof Error) {
        if (/encrypted|passphrase/i.test(parsed.message)) {
            throw new BadRequest("Encrypted SSH private keys are not supported. Please provide an unencrypted private key.");
        }
        throw new BadRequest("Invalid SSH private key. Please provide a valid unencrypted PEM or OpenSSH private key.");
    }

    if (!parsed.isPrivateKey()) {
        throw new BadRequest("Expected an SSH private key, but received a public key.");
    }

    if (!SUPPORTED_KEY_TYPES.has(parsed.type)) {
        throw new BadRequest(`Unsupported SSH key algorithm: ${parsed.type}`);
    }

    const derived = formatOpenSshPublicKey(parsed, comment);

    if (rawPublicKey?.trim()) {
        const parsedPublic = parseOpenSshPublicKey(rawPublicKey);
        if (parsedPublic.fingerprint !== derived.fingerprint) {
            throw new BadRequest("The provided public key does not match the private key.");
        }
        return { publicKey: parsedPublic.publicKey, privateKey, fingerprint: parsedPublic.fingerprint };
    }

    return { publicKey: derived.publicKey, privateKey, fingerprint: derived.fingerprint };
}
