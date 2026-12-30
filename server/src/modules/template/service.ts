import { getTableColumns, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { service } from "../../database/schema";
import type { Actor } from "../../lib/access";
import { BadRequest } from "../../lib/errors";
import { assertProjectExists, assertReleaseNameAvailable, assertValidReleaseName, slugify, toPublicService } from "../service/service";
import type { TemplateModel } from "./model";

const CHART_URL_PROTOCOLS = new Set(["oci:", "https:"]);

export function assertValidChartUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!trimmed || /\s/.test(trimmed)) {
        throw new BadRequest("Chart URL must be a valid oci:// or https:// URL");
    }

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new BadRequest("Chart URL must be a valid oci:// or https:// URL");
    }

    if (!CHART_URL_PROTOCOLS.has(parsed.protocol) || !parsed.hostname) {
        throw new BadRequest("Chart URL must be a valid oci:// or https:// URL");
    }

    return trimmed;
}

export abstract class Template {
    static async create(actor: Actor, body: TemplateModel["createBody"]) {
        const project = await assertProjectExists(actor, body.projectId);

        const name = body.name.trim();
        const releaseName = slugify(name);
        assertValidReleaseName(releaseName);
        assertValidChartUrl(body.chart);

        await assertReleaseNameAvailable(project.id, releaseName);

        const id = nanoid();
        const [row] = await db
            .insert(service)
            .values({
                id,
                name,
                description: body.description?.trim() ?? "",
                kind: "template",
                releaseName,
                projectId: project.id,
                userId: actor.userId,
            })
            .returning({ ...getTableColumns(service), namespace: sql<string>`${project.namespace}` });

        return {
            success: true,
            message: "Template service created successfully",
            data: toPublicService(row, true),
        };
    }
}
