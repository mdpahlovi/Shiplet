import crypto from "node:crypto";
import { BadRequest } from "../../lib/errors";

export type SshKeyType = "ed25519" | "rsa";

const SUPPORTED_PUBLIC_KEY_PREFIXES = new Set([
    "ssh-ed25519",
    "ssh-rsa",
    "ecdsa-sha2-nistp256",
    "ecdsa-sha2-nistp384",
    "ecdsa-sha2-nistp521",
    "sk-ssh-ed25519@openssh.com",
    "sk-ecdsa-sha2-nistp256@openssh.com",
]);

function encodeSshBuffer(buf: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(buf.length, 0);
    return Buffer.concat([len, buf]);
}

function encodeSshString(str: string): Buffer {
    return encodeSshBuffer(Buffer.from(str, "utf8"));
}

function encodeSshMpint(buf: Buffer): Buffer {
    let start = 0;
    while (start < buf.length && buf[start] === 0) start++;
    const trimmed = buf.subarray(start);
    if (trimmed.length === 0) return encodeSshBuffer(Buffer.alloc(0));
    if (trimmed[0] & 0x80) {
        return encodeSshBuffer(Buffer.concat([Buffer.from([0x00]), trimmed]));
    }
    return encodeSshBuffer(trimmed);
}

export function computeFingerprint(blob: Buffer): string {
    const hash = crypto.createHash("sha256").update(blob).digest("base64").replace(/=+$/, "");
    return `SHA256:${hash}`;
}

function publicKeyObjectToOpenSsh(publicKeyObj: crypto.KeyObject, comment?: string): { publicKey: string; fingerprint: string } {
    const type = publicKeyObj.asymmetricKeyType;
    const jwk = publicKeyObj.export({ format: "jwk" });

    let algo: string;
    let blob: Buffer;

    if (type === "ed25519" && jwk.x) {
        algo = "ssh-ed25519";
        const rawKey = Buffer.from(jwk.x, "base64url");
        blob = Buffer.concat([encodeSshString(algo), encodeSshBuffer(rawKey)]);
    } else if (type === "rsa" && jwk.e && jwk.n) {
        algo = "ssh-rsa";
        const e = Buffer.from(jwk.e, "base64url");
        const n = Buffer.from(jwk.n, "base64url");
        blob = Buffer.concat([encodeSshString(algo), encodeSshMpint(e), encodeSshMpint(n)]);
    } else if (type === "ec" && jwk.crv && jwk.x && jwk.y) {
        const curveMap: Record<string, { algo: string; name: string }> = {
            "P-256": { algo: "ecdsa-sha2-nistp256", name: "nistp256" },
            "P-384": { algo: "ecdsa-sha2-nistp384", name: "nistp384" },
            "P-521": { algo: "ecdsa-sha2-nistp521", name: "nistp521" },
        };
        const mapped = curveMap[jwk.crv];
        if (!mapped) throw new BadRequest(`Unsupported ECDSA curve: ${jwk.crv}`);
        algo = mapped.algo;
        const point = Buffer.concat([Buffer.from([0x04]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
        blob = Buffer.concat([encodeSshString(algo), encodeSshString(mapped.name), encodeSshBuffer(point)]);
    } else {
        throw new BadRequest(`Unsupported SSH key algorithm: ${type ?? "unknown"}`);
    }

    const suffix = comment?.trim() ? ` ${comment.trim()}` : "";
    return {
        publicKey: `${algo} ${blob.toString("base64")}${suffix}`,
        fingerprint: computeFingerprint(blob),
    };
}

export function parseOpenSshPublicKey(raw: string): { publicKey: string; fingerprint: string } {
    const trimmed = raw.trim().replace(/\r?\n/g, " ");
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) {
        throw new BadRequest("Invalid SSH public key format. Expected '<type> <base64-key> [comment]'.");
    }

    const [prefix, keyBase64, ...commentParts] = parts;
    if (!SUPPORTED_PUBLIC_KEY_PREFIXES.has(prefix)) {
        throw new BadRequest(`Unsupported SSH public key type: ${prefix}`);
    }

    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(keyBase64)) {
        throw new BadRequest("Invalid base64 encoding in SSH public key.");
    }

    const blob = Buffer.from(keyBase64, "base64");
    if (blob.length < 16) {
        throw new BadRequest("Invalid SSH public key data.");
    }

    const algoLen = blob.readUInt32BE(0);
    if (algoLen + 4 > blob.length) {
        throw new BadRequest("Corrupted SSH public key payload.");
    }
    const embeddedAlgo = blob.subarray(4, 4 + algoLen).toString("utf8");
    if (embeddedAlgo !== prefix) {
        throw new BadRequest("SSH public key type does not match key payload.");
    }

    const comment = commentParts.join(" ").trim();
    return {
        publicKey: comment ? `${prefix} ${keyBase64} ${comment}` : `${prefix} ${keyBase64}`,
        fingerprint: computeFingerprint(blob),
    };
}

export function generateSshKeyPair(
    type: SshKeyType = "ed25519",
    comment = "shiplet",
): {
    publicKey: string;
    privateKey: string;
    fingerprint: string;
} {
    const { publicKey: pubObj, privateKey: privObj } =
        type === "rsa" ? crypto.generateKeyPairSync("rsa", { modulusLength: 4096 }) : crypto.generateKeyPairSync("ed25519");

    const privateKey = privObj.export({ type: "pkcs8", format: "pem" }).toString();
    const { publicKey, fingerprint } = publicKeyObjectToOpenSsh(pubObj, comment);

    return { publicKey, privateKey, fingerprint };
}

export function resolveImportedKeyPair(
    rawPrivateKey: string,
    rawPublicKey?: string | null,
    comment?: string,
): { publicKey: string; privateKey: string; fingerprint: string } {
    const privateKey = rawPrivateKey.trim();

    try {
        const privObj = crypto.createPrivateKey(privateKey);
        const pubObj = crypto.createPublicKey(privObj);
        const derived = publicKeyObjectToOpenSsh(pubObj, comment);

        if (rawPublicKey?.trim()) {
            const parsed = parseOpenSshPublicKey(rawPublicKey);
            if (parsed.fingerprint !== derived.fingerprint) {
                throw new BadRequest("The provided public key does not match the private key.");
            }
            return { publicKey: parsed.publicKey, privateKey, fingerprint: parsed.fingerprint };
        }

        return { publicKey: derived.publicKey, privateKey, fingerprint: derived.fingerprint };
    } catch (error) {
        if (error instanceof BadRequest) throw error;

        // OpenSSH-formatted private keys may not be directly parsable by Node/Bun's createPrivateKey;
        // allow storing them if a valid OpenSSH public key is also supplied.
        if (privateKey.includes("BEGIN OPENSSH PRIVATE KEY")) {
            if (!rawPublicKey?.trim()) {
                throw new BadRequest("OpenSSH-format private keys require the matching public key to be provided as well.");
            }
            const parsed = parseOpenSshPublicKey(rawPublicKey);
            return { publicKey: parsed.publicKey, privateKey, fingerprint: parsed.fingerprint };
        }

        throw new BadRequest("Invalid SSH private key. Please provide a valid unencrypted PEM or OpenSSH private key.");
    }
}
