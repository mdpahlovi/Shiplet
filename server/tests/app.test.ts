import { describe, expect, it } from "bun:test";
import { createTestUser, request } from "./helpers";

describe("app", () => {
    it("returns 404 for unknown routes", async () => {
        const res = await request("GET", "/api/does-not-exist");
        expect(res.status).toBe(404);
    });

    it("rejects unauthenticated requests to protected routes", async () => {
        const res = await request("DELETE", "/api/upload", { body: { urls: [] } });
        expect(res.status).toBe(401);
        expect(res.body.code).toBe("UNAUTHORIZED");
    });

    it("accepts authenticated requests with an active organization", async () => {
        const user = await createTestUser();
        const res = await request("DELETE", "/api/upload", { cookie: user.cookie, body: { urls: [] } });
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
    });
});
