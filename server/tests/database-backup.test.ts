import { afterEach, describe, expect, it } from "bun:test";
import {
    assertValidCron,
    buildBackupValues,
    cronJobNameOf,
    isSupported,
    prefixOf,
    secretNameOf,
} from "../src/modules/database/backup";
import {
    deleteS3Object,
    listS3Objects,
    parseListObjectsV2Xml,
    pruneS3Objects,
    type S3ConnectionConfig,
} from "../src/modules/s3-backup/s3";
import { mockFetch } from "./helpers";

const s3Config: S3ConnectionConfig = {
    provider: "r2",
    bucket: "shiplet-backups",
    region: "auto",
    endpoint: "https://acct.r2.cloudflarestorage.com",
    accessKeyId: "AKIAEXAMPLE",
    secretAccessKey: "super-secret-key",
};

let fetchMock: ReturnType<typeof mockFetch> | undefined;
afterEach(() => {
    fetchMock?.restore();
    fetchMock = undefined;
});

describe("database backup helpers", () => {
    it("supports postgresql, mysql, and mongodb but not redis", () => {
        expect(isSupported("postgresql")).toBe(true);
        expect(isSupported("mysql")).toBe(true);
        expect(isSupported("mongodb")).toBe(true);
        expect(isSupported("redis")).toBe(false);
    });

    it("validates standard 5-field cron expressions and Kubernetes macros", () => {
        expect(assertValidCron("0 3 * * *")).toBe("0 3 * * *");
        expect(assertValidCron("  */15  0-23/2  1,15  *  0-6 ")).toBe("*/15 0-23/2 1,15 * 0-6");
        expect(assertValidCron("@daily")).toBe("@daily");
        expect(assertValidCron("@hourly")).toBe("@hourly");
        expect(assertValidCron("0 3 * * MON-FRI")).toBe("0 3 * * MON-FRI");

        expect(() => assertValidCron("")).toThrow();
        expect(() => assertValidCron("0 3 * *")).toThrow();
        expect(() => assertValidCron("0 3 * * * *")).toThrow();
        expect(() => assertValidCron("60 3 * * *")).toThrow();
        expect(() => assertValidCron("0 24 * * *")).toThrow();
        expect(() => assertValidCron("0 3 0 * *")).toThrow();
        expect(() => assertValidCron("0 3 * 13 *")).toThrow();
        expect(() => assertValidCron("0 3 * * 8")).toThrow();
        expect(() => assertValidCron("10-5 * * * *")).toThrow();
        expect(() => assertValidCron("*/0 * * * *")).toThrow();
        expect(() => assertValidCron("0 0 31 2 *")).toThrow();
    });

    it("matches HelmForge CronJob and Secret naming conventions", () => {
        expect(cronJobNameOf("postgresql", "main-db")).toBe("main-db-postgresql-backup");
        expect(cronJobNameOf("mysql", "orders")).toBe("orders-mysql-backup");
        expect(cronJobNameOf("mongodb", "events")).toBe("events-mongodb-backup");
        expect(cronJobNameOf("mongodb", "my-mongodb")).toBe("my-mongodb-backup");
        expect(secretNameOf("main-db")).toBe("main-db-backup-secret");
        expect(prefixOf("proj-acme", "main-db")).toBe("proj-acme/main-db");
    });

    it("builds HelmForge backup values for enabled, suspended, and disabled states", () => {
        expect(
            buildBackupValues({
                namespace: "proj-acme",
                release: "main-db",
                enabled: true,
                schedule: "0 3 * * *",
                s3: { endpoint: s3Config.endpoint, bucket: s3Config.bucket },
            }),
        ).toEqual({
            enabled: true,
            schedule: "0 3 * * *",
            suspend: false,
            archivePrefix: "main-db",
            s3: {
                endpoint: "https://acct.r2.cloudflarestorage.com",
                bucket: "shiplet-backups",
                prefix: "proj-acme/main-db",
                createBucketIfNotExists: false,
                existingSecret: "main-db-backup-secret",
            },
        });

        expect(
            buildBackupValues({
                namespace: "proj-acme",
                release: "main-db",
                enabled: false,
                schedule: "0 3 * * *",
                s3: { endpoint: s3Config.endpoint, bucket: s3Config.bucket },
            }),
        ).toMatchObject({
            enabled: true,
            suspend: true,
        });

        expect(
            buildBackupValues({
                namespace: "proj-acme",
                release: "main-db",
                enabled: false,
                schedule: "0 3 * * *",
                s3: null,
            }),
        ).toEqual({ enabled: false });
    });
});

describe("S3 object listing, deletion, and retention pruning", () => {
    it("parses S3 ListObjectsV2 XML responses", () => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
        <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
            <IsTruncated>false</IsTruncated>
            <Contents>
                <Key>proj-acme/main-db/main-db-postgresql-20261210T030000Z.sql.gz</Key>
                <LastModified>2026-12-10T03:00:00.000Z</LastModified>
                <Size>1048576</Size>
            </Contents>
            <Contents>
                <Key>proj-acme/main-db/</Key>
                <LastModified>2026-12-09T00:00:00.000Z</LastModified>
                <Size>0</Size>
            </Contents>
        </ListBucketResult>`;

        const parsed = parseListObjectsV2Xml(xml);
        expect(parsed.isTruncated).toBe(false);
        expect(parsed.objects).toHaveLength(1);
        expect(parsed.objects[0]).toEqual({
            key: "proj-acme/main-db/main-db-postgresql-20261210T030000Z.sql.gz",
            filename: "main-db-postgresql-20261210T030000Z.sql.gz",
            sizeBytes: 1048576,
            lastModified: new Date("2026-12-10T03:00:00.000Z"),
        });
    });

    it("lists objects sorted newest first and prunes stale backups beyond retention", async () => {
        const deletedUrls: string[] = [];

        fetchMock = mockFetch((url, init) => {
            if (init?.method === "DELETE") {
                deletedUrls.push(url);
                return new Response(null, { status: 204 });
            }

            return new Response(
                `<?xml version="1.0" encoding="UTF-8"?>
                <ListBucketResult>
                    <IsTruncated>false</IsTruncated>
                    <Contents>
                        <Key>proj/db/old.sql.gz</Key>
                        <LastModified>2026-12-01T03:00:00.000Z</LastModified>
                        <Size>100</Size>
                    </Contents>
                    <Contents>
                        <Key>proj/db/newest.sql.gz</Key>
                        <LastModified>2026-12-03T03:00:00.000Z</LastModified>
                        <Size>300</Size>
                    </Contents>
                    <Contents>
                        <Key>proj/db/middle.sql.gz</Key>
                        <LastModified>2026-12-02T03:00:00.000Z</LastModified>
                        <Size>200</Size>
                    </Contents>
                </ListBucketResult>`,
                { status: 200 },
            );
        });

        const items = await listS3Objects(s3Config, "proj/db/");
        expect(items.map((i) => i.filename)).toEqual(["newest.sql.gz", "middle.sql.gz", "old.sql.gz"]);

        const removedCount = await pruneS3Objects(s3Config, "proj/db/", 2);
        expect(removedCount).toBe(1);
        expect(deletedUrls).toHaveLength(1);
        expect(deletedUrls[0]).toContain("/proj/db/old.sql.gz");

        await deleteS3Object(s3Config, "proj/db/middle.sql.gz");
        expect(deletedUrls).toHaveLength(2);
    });
});
