import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../src/database";
import { s3Backup } from "../src/database/schema";
import { buildS3RequestUrl, normalizeBucket, normalizeEndpoint, normalizeRegion, signAwsV4Request } from "../src/modules/s3-backup/s3";
import { createTestUser, mockFetch, request, type TestUser } from "./helpers";

const base = {
    name: "Production R2",
    description: "Daily database backups",
    provider: "r2" as const,
    bucket: "shiplet-db-backups",
    region: "auto",
    endpoint: "https://account123.r2.cloudflarestorage.com",
    accessKeyId: "AKIAEXAMPLEACCESSKEY",
    secretAccessKey: "super-secret-s3-key",
};

let fetchMock: ReturnType<typeof mockFetch> | undefined;
afterEach(() => {
    fetchMock?.restore();
    fetchMock = undefined;
});

describe("s3-backup helpers", () => {
    it("normalizes and validates bucket names", () => {
        expect(normalizeBucket(" s3://shiplet-backups/ ")).toBe("shiplet-backups");
        expect(normalizeBucket("my.backup-bucket.1")).toBe("my.backup-bucket.1");
        expect(() => normalizeBucket("")).toThrow();
        expect(() => normalizeBucket("ab")).toThrow();
        expect(() => normalizeBucket("Bad_Bucket")).toThrow();
        expect(() => normalizeBucket("bad..bucket")).toThrow();
    });

    it("normalizes regions with provider defaults", () => {
        expect(normalizeRegion("r2", "")).toBe("auto");
        expect(normalizeRegion("s3", undefined)).toBe("us-east-1");
        expect(normalizeRegion("b2", " us-west-004 ")).toBe("us-west-004");
        expect(() => normalizeRegion("s3", "us east 1")).toThrow();
    });

    it("normalizes endpoints with AWS S3 default", () => {
        expect(normalizeEndpoint("s3", "eu-west-1", "")).toBe("https://s3.eu-west-1.amazonaws.com");
        expect(normalizeEndpoint("r2", "auto", "account123.r2.cloudflarestorage.com/")).toBe("https://account123.r2.cloudflarestorage.com");
        expect(normalizeEndpoint("minio", "us-east-1", "http://127.0.0.1:9000/")).toBe("http://127.0.0.1:9000");
        expect(() => normalizeEndpoint("r2", "auto", "")).toThrow();
        expect(() => normalizeEndpoint("custom", "us-east-1", "ftp://example.com")).toThrow();
    });

    it("builds virtual-hosted and path-style S3 URLs", () => {
        expect(buildS3RequestUrl("s3", "https://s3.us-east-1.amazonaws.com", "my-bucket").toString()).toBe(
            "https://my-bucket.s3.us-east-1.amazonaws.com/",
        );
        expect(buildS3RequestUrl("minio", "https://minio.example.com", "my-bucket").toString()).toBe("https://minio.example.com/my-bucket");
        expect(buildS3RequestUrl("custom", "http://127.0.0.1:9000", "my-bucket").toString()).toBe("http://127.0.0.1:9000/my-bucket");
    });

    it("signs requests with AWS Signature Version 4", () => {
        const url = new URL("https://my-bucket.s3.us-east-1.amazonaws.com/");
        const headers = signAwsV4Request({
            method: "HEAD",
            url,
            region: "us-east-1",
            accessKeyId: "AKIAIOSFODNN7EXAMPLE",
            secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
            now: new Date("2026-01-15T12:00:00.000Z"),
        });

        expect(headers.Host).toBe("my-bucket.s3.us-east-1.amazonaws.com");
        expect(headers["x-amz-date"]).toBe("20260115T120000Z");
        expect(headers["x-amz-content-sha256"]).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        expect(headers.Authorization).toMatch(
            /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20260115\/us-east-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/,
        );
    });
});

describe("s3-backups API", () => {
    let owner: TestUser;
    let teammate: TestUser;
    let outsider: TestUser;

    beforeAll(async () => {
        owner = await createTestUser();
        teammate = await createTestUser({ organizationId: owner.organizationId });
        outsider = await createTestUser();
    });

    it("requires authentication", async () => {
        const res = await request("GET", "/api/s3-backups");
        expect(res.status).toBe(401);
    });

    it("validates the request body", async () => {
        const res = await request("POST", "/api/s3-backups", { cookie: owner.cookie, body: { name: "" } });
        expect(res.status).toBe(422);
    });

    it("creates an S3 backup destination, encrypts the secret key, and never returns it", async () => {
        const res = await request("POST", "/api/s3-backups", { cookie: owner.cookie, body: base });
        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({
            name: "Production R2",
            description: "Daily database backups",
            provider: "r2",
            bucket: "shiplet-db-backups",
            region: "auto",
            endpoint: "https://account123.r2.cloudflarestorage.com",
            accessKeyId: "AKIAEXAMPLEACCESSKEY",
            shared: false,
            canManage: true,
        });
        expect(res.body.data.secretAccessKey).toBeUndefined();
        expect(res.body.data.organizationId).toBeUndefined();

        const [row] = await db.select().from(s3Backup).where(eq(s3Backup.id, res.body.data.id));
        expect(row.secretAccessKey).not.toBe("super-secret-s3-key");
        expect(row.secretAccessKey.startsWith("enc:v1:")).toBe(true);
    });

    it("applies sensible defaults for AWS S3", async () => {
        const awsRes = await request("POST", "/api/s3-backups", {
            cookie: owner.cookie,
            body: {
                name: "AWS Default",
                provider: "s3",
                bucket: "aws-shiplet-backups",
                accessKeyId: "AKIA123",
                secretAccessKey: "secret-123",
            },
        });
        expect(awsRes.status).toBe(200);
        expect(awsRes.body.data).toMatchObject({
            region: "us-east-1",
            endpoint: "https://s3.us-east-1.amazonaws.com",
        });
    });

    it("scopes private destinations to their owner and shared ones to the organization", async () => {
        const shared = await request("POST", "/api/s3-backups", {
            cookie: owner.cookie,
            body: { ...base, name: "Shared Offsite B2", provider: "b2", shared: true },
        });
        expect(shared.status).toBe(200);

        const teammateList = await request("GET", "/api/s3-backups", { cookie: teammate.cookie });
        const names = teammateList.body.data.map((d: { name: string }) => d.name);
        expect(names).toContain("Shared Offsite B2");
        expect(names).not.toContain("Production R2");

        const outsiderList = await request("GET", "/api/s3-backups", { cookie: outsider.cookie });
        expect(outsiderList.body.data).toHaveLength(0);

        const outsiderGet = await request("GET", `/api/s3-backups/${shared.body.data.id}`, { cookie: outsider.cookie });
        expect(outsiderGet.status).toBe(404);
    });

    it("lets only the creator or an organization admin modify a shared destination", async () => {
        const created = await request("POST", "/api/s3-backups", {
            cookie: owner.cookie,
            body: { ...base, name: "Team Backups", shared: true },
        });
        const id = created.body.data.id;

        const teammateView = await request("GET", `/api/s3-backups/${id}`, { cookie: teammate.cookie });
        expect(teammateView.body.data.canManage).toBe(false);

        const forbiddenUpdate = await request("PUT", `/api/s3-backups/${id}`, {
            cookie: teammate.cookie,
            body: { name: "Hijacked" },
        });
        expect(forbiddenUpdate.status).toBe(403);

        const forbiddenDelete = await request("DELETE", `/api/s3-backups/${id}`, { cookie: teammate.cookie });
        expect(forbiddenDelete.status).toBe(403);

        const admin = await createTestUser({ organizationId: owner.organizationId, role: "admin" });
        const adminUpdate = await request("PUT", `/api/s3-backups/${id}`, {
            cookie: admin.cookie,
            body: { name: "Renamed by admin" },
        });
        expect(adminUpdate.status).toBe(200);
        expect(adminUpdate.body.data.name).toBe("Renamed by admin");
    });

    it("updates fields and preserves the stored secret key when omitted or empty", async () => {
        const created = await request("POST", "/api/s3-backups", { cookie: owner.cookie, body: base });
        const id = created.body.data.id;
        const [before] = await db.select().from(s3Backup).where(eq(s3Backup.id, id));

        const updated = await request("PUT", `/api/s3-backups/${id}`, {
            cookie: owner.cookie,
            body: { name: "Updated R2", secretAccessKey: "" },
        });
        expect(updated.status).toBe(200);
        expect(updated.body.data).toMatchObject({ name: "Updated R2" });

        const [after] = await db.select().from(s3Backup).where(eq(s3Backup.id, id));
        expect(after.secretAccessKey).toBe(before.secretAccessKey);

        await request("PUT", `/api/s3-backups/${id}`, {
            cookie: owner.cookie,
            body: { secretAccessKey: "rotated-secret-key" },
        });
        const [rotated] = await db.select().from(s3Backup).where(eq(s3Backup.id, id));
        expect(rotated.secretAccessKey).not.toBe(before.secretAccessKey);
    });

    it("deletes an S3 backup destination", async () => {
        const created = await request("POST", "/api/s3-backups", { cookie: owner.cookie, body: base });
        const id = created.body.data.id;

        const res = await request("DELETE", `/api/s3-backups/${id}`, { cookie: owner.cookie });
        expect(res.status).toBe(200);

        const after = await request("GET", `/api/s3-backups/${id}`, { cookie: owner.cookie });
        expect(after.status).toBe(404);
    });

    describe("connection test", () => {
        it("succeeds with valid S3 credentials", async () => {
            fetchMock = mockFetch((_url, init) => {
                const headers = init.headers as Record<string, string>;
                expect(init.method).toBe("HEAD");
                expect(headers.Authorization).toContain("AWS4-HMAC-SHA256 Credential=AKIAEXAMPLEACCESSKEY/");
                return new Response(null, { status: 200 });
            });

            const res = await request("POST", "/api/s3-backups/test", { cookie: owner.cookie, body: base });
            expect(res.status).toBe(200);
            expect(res.body.data).toMatchObject({
                ok: true,
                bucket: "shiplet-db-backups",
                region: "auto",
            });
            expect(fetchMock.calls[0].url).toBe("https://shiplet-db-backups.account123.r2.cloudflarestorage.com/");
        });

        it("fails on access denied, missing bucket, region mismatch, and unreachable endpoints", async () => {
            fetchMock = mockFetch(() => new Response(null, { status: 403 }));
            const denied = await request("POST", "/api/s3-backups/test", { cookie: owner.cookie, body: base });
            expect(denied.status).toBe(400);
            expect(denied.body.message).toContain("authentication failed");

            fetchMock.restore();
            fetchMock = mockFetch(() => new Response(null, { status: 404 }));
            const missing = await request("POST", "/api/s3-backups/test", { cookie: owner.cookie, body: base });
            expect(missing.status).toBe(400);
            expect(missing.body.message).toContain("not found");

            fetchMock.restore();
            fetchMock = mockFetch(() => new Response(null, { status: 301, headers: { "x-amz-bucket-region": "eu-central-1" } }));
            const wrongRegion = await request("POST", "/api/s3-backups/test", { cookie: owner.cookie, body: base });
            expect(wrongRegion.status).toBe(400);
            expect(wrongRegion.body.message).toContain("eu-central-1");

            fetchMock.restore();
            fetchMock = mockFetch(() => {
                throw new Error("getaddrinfo ENOTFOUND");
            });
            const unreachable = await request("POST", "/api/s3-backups/test", { cookie: owner.cookie, body: base });
            expect(unreachable.status).toBe(400);
            expect(unreachable.body.message).toContain("Could not reach S3 endpoint");
        });

        it("tests a saved destination using its decrypted secret key", async () => {
            const created = await request("POST", "/api/s3-backups", { cookie: owner.cookie, body: base });
            fetchMock = mockFetch((_url, init) => {
                const headers = init.headers as Record<string, string>;
                expect(headers.Authorization).toContain("AWS4-HMAC-SHA256");
                return new Response(null, { status: 200 });
            });

            const res = await request("POST", `/api/s3-backups/${created.body.data.id}/test`, { cookie: owner.cookie });
            expect(res.status).toBe(200);
            expect(res.body.data.ok).toBe(true);
        });
    });
});
