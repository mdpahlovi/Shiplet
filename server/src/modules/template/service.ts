import { getTableColumns, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { service } from "../../database/schema";
import type { Actor } from "../../lib/access";
import { BadRequest } from "../../lib/errors";
import { assertProjectExists, assertReleaseNameAvailable, assertValidReleaseName, slugify, toPublicService } from "../service/service";
import { fetchChartValues } from "./chart";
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

export function assertValidValuesYaml(rawValues: string): string {
    if (!rawValues.trim()) return "";

    let parsed: unknown;
    try {
        parsed = Bun.YAML.parse(rawValues);
    } catch {
        throw new BadRequest("Values must be valid YAML");
    }

    if (parsed !== null && parsed !== undefined && (typeof parsed !== "object" || Array.isArray(parsed))) {
        throw new BadRequest("Values YAML must be a key-value mapping");
    }

    return rawValues;
}

export abstract class Template {
    static async values(body: TemplateModel["valuesBody"]) {
        const chart = assertValidChartUrl(body.chart);
        const data = await fetchChartValues(chart);

        return {
            success: true,
            message: data.values ? "Chart values fetched successfully" : "Chart has no values.yaml",
            data,
        };
    }

    static async create(actor: Actor, body: TemplateModel["createBody"]) {
        const project = await assertProjectExists(actor, body.projectId);

        const name = body.name.trim();
        const releaseName = slugify(name);
        assertValidReleaseName(releaseName);
        assertValidChartUrl(body.chart);
        assertValidValuesYaml(body.values);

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
