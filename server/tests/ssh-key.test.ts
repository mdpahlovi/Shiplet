import { describe, expect, it } from "bun:test";
import crypto from "node:crypto";
import { utils } from "ssh2";
import { generateSshKeyPair, normalizePrivateKey, parseOpenSshPublicKey, resolveImportedKeyPair } from "../src/modules/ssh-key/keys";

describe("ssh-key helpers", () => {
    it("generates OpenSSH Ed25519 keypairs parseable directly by ssh2", () => {
        const pair = generateSshKeyPair("ed25519", "prod-node");
        expect(pair.privateKey).toContain("BEGIN OPENSSH PRIVATE KEY");
        expect(pair.publicKey).toMatch(/^ssh-ed25519 [A-Za-z0-9+/]+=* prod-node$/);
        expect(pair.fingerprint).toMatch(/^SHA256:[A-Za-z0-9+/]+$/);

        const parsed = utils.parseKey(pair.privateKey);
        expect(parsed instanceof Error).toBe(false);
        if (!(parsed instanceof Error)) {
            expect(parsed.isPrivateKey()).toBe(true);
            expect(parsed.type).toBe("ssh-ed25519");
        }
    });

    it("imports OpenSSH private keys without requiring a separate public key", () => {
        const generated = utils.generateKeyPairSync("ed25519", { comment: "alice@laptop" });
        const resolved = resolveImportedKeyPair(generated.private, undefined, "fallback-name");

        expect(resolved.publicKey).toBe(generated.public.trim());
        expect(resolved.fingerprint).toMatch(/^SHA256:/);
    });

    it("verifies a matching public key and rejects a mismatched one for OpenSSH keys", () => {
        const first = utils.generateKeyPairSync("ed25519", { comment: "key-one" });
        const second = utils.generateKeyPairSync("ed25519", { comment: "key-two" });

        const customCommentPub = `${first.public.trim().split(" ").slice(0, 2).join(" ")} custom-comment`;
        const matched = resolveImportedKeyPair(first.private, customCommentPub, "ignored");
        expect(matched.publicKey).toBe(customCommentPub);

        expect(() => resolveImportedKeyPair(first.private, second.public, "mismatch")).toThrow("does not match");
    });

    it("normalizes and imports PKCS#8 PEM private keys (Ed25519, RSA, ECDSA)", () => {
        const edPkcs8 = crypto.generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
        const rsaPkcs8 = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
        const ecPkcs8 = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();

        for (const [pem, expectedPrefix] of [
            [edPkcs8, "ssh-ed25519"],
            [rsaPkcs8, "ssh-rsa"],
            [ecPkcs8, "ecdsa-sha2-nistp256"],
        ] as const) {
            const resolved = resolveImportedKeyPair(pem, undefined, "imported");
            expect(resolved.publicKey.startsWith(`${expectedPrefix} `)).toBe(true);
            expect(resolved.publicKey.endsWith(" imported")).toBe(true);
            expect(utils.parseKey(normalizePrivateKey(resolved.privateKey)) instanceof Error).toBe(false);
        }
    });

    it("rejects encrypted private keys, public keys passed as private keys, and invalid input", () => {
        const encryptedOpenSsh = utils.generateKeyPairSync("ed25519", {
            passphrase: "secret",
            cipher: "aes256-ctr",
            rounds: 16,
        });
        expect(() => resolveImportedKeyPair(encryptedOpenSsh.private)).toThrow("Encrypted SSH private keys are not supported");

        const encryptedPkcs8 = crypto
            .generateKeyPairSync("ed25519")
            .privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "secret" })
            .toString();
        expect(() => resolveImportedKeyPair(encryptedPkcs8)).toThrow("Encrypted SSH private keys are not supported");

        const generated = utils.generateKeyPairSync("ed25519");
        expect(() => resolveImportedKeyPair(generated.public)).toThrow("received a public key");

        expect(() => resolveImportedKeyPair("-----BEGIN OPENSSH PRIVATE KEY-----\ngarbage\n-----END OPENSSH PRIVATE KEY-----")).toThrow(
            "Invalid SSH private key",
        );
    });

    it("rejects FIDO sk-* and unsupported public keys", () => {
        expect(() => parseOpenSshPublicKey("sk-ssh-ed25519@openssh.com AAAAGnNrLXNzaC1lZDI1NTE5QG9wZW5zc2guY29tAAAAIA==")).toThrow();
        expect(() => parseOpenSshPublicKey("not-a-valid-key")).toThrow();
    });
});
