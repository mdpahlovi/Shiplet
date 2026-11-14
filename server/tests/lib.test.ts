import { describe, expect, it } from "bun:test";
import { decrypt, encrypt } from "../src/lib/crypto";
import { signState, verifyState } from "../src/lib/state";
import { isLocalUrl } from "../src/lib/url";

describe("crypto", () => {
    it("round-trips secrets", () => {
        const cipher = encrypt("s3cr3t-value");
        expect(cipher).not.toContain("s3cr3t-value");
        expect(cipher.startsWith("enc:v1:")).toBe(true);
        expect(decrypt(cipher)).toBe("s3cr3t-value");
    });

    it("uses a random IV for each encryption", () => {
        expect(encrypt("same")).not.toBe(encrypt("same"));
    });

    it("rejects tampered ciphertext", () => {
        const cipher = encrypt("value");
        const tampered = cipher.slice(0, -2) + (cipher.endsWith("A") ? "BB" : "AA");
        expect(() => decrypt(tampered)).toThrow();
    });

    it("returns legacy plaintext values unchanged", () => {
        expect(decrypt("plain")).toBe("plain");
    });
});

describe("state", () => {
    it("verifies signed payloads", () => {
        const token = signState({ organizationId: "org_1", userId: "user_1" });
        expect(verifyState<{ organizationId: string }>(token).organizationId).toBe("org_1");
    });

    it("rejects tampered tokens", () => {
        const token = signState({ organizationId: "org_1" });
        const [, sig] = token.split(".");
        const forged = `${Buffer.from(JSON.stringify({ organizationId: "org_2", exp: 9999999999 })).toString("base64url")}.${sig}`;
        expect(() => verifyState(forged)).toThrow("Invalid or expired state");
        expect(() => verifyState("garbage")).toThrow("Invalid or expired state");
        expect(() => verifyState(undefined)).toThrow("Invalid or expired state");
    });

    it("rejects expired tokens", () => {
        const token = signState({ organizationId: "org_1" }, -1);
        expect(() => verifyState(token)).toThrow("Invalid or expired state");
    });
});

describe("url", () => {
    it("detects local hosts", () => {
        expect(isLocalUrl("http://localhost:4000")).toBe(true);
        expect(isLocalUrl("http://127.0.0.1")).toBe(true);
        expect(isLocalUrl("http://192.168.1.10")).toBe(true);
        expect(isLocalUrl("https://shiplet.example.com")).toBe(false);
    });
});
