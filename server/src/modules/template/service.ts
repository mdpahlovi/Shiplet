import { and, eq, getTableColumns, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { project, service, template } from "../../database/schema";
import { assertCanManage, getOrganizationOwnerEmail, type Actor } from "../../lib/access";
import { BadRequest, NotFound } from "../../lib/errors";
import { assertProjectExists, assertReleaseNameAvailable, assertValidReleaseName, slugify, toPublicService } from "../service/service";
import { Chart } from "./chart";
import { Domain } from "./domain";
import type { TemplateModel } from "./model";
import { parseChartUrl } from "./source";
import { fetchChartValues } from "./values";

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
    static async find(actor: Actor, id: string) {
        const [row] = await db
            .select({
                namespace: project.namespace,
                kind: service.kind,
                release: service.releaseName,
                userId: service.userId,
                template,
            })
            .from(service)
            .innerJoin(project, eq(service.projectId, project.id))
            .leftJoin(template, eq(template.serviceId, service.id))
            .where(and(eq(service.id, id), eq(project.organizationId, actor.organizationId)))
            .limit(1);

        if (!row) throw new NotFound("Service not found");
        if (row.kind !== "template") throw new BadRequest("Service is not a template");
        if (!row.template) throw new NotFound("Template details not found");

        return {
            namespace: row.namespace,
            release: row.release,
            userId: row.userId,
            template: row.template,
        };
    }

    static async values(body: TemplateModel["valuesBody"]) {
        const source = parseChartUrl(body.chart);
        const data = await fetchChartValues(source);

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

        const source = parseChartUrl(body.chart);
        const values = assertValidValuesYaml(body.values);

        await assertReleaseNameAvailable(project.id, releaseName);

        const id = nanoid();
        await Chart.deploy({
            namespace: project.namespace,
            release: releaseName,
            source,
            values,
        });

        try {
            const row = await db.transaction(async (tx) => {
                const [created] = await tx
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

                await tx.insert(template).values({ serviceId: id, chart: source.url, values });

                return created;
            });

            return {
                success: true,
                message: "Template service created successfully",
                data: toPublicService(row, true),
            };
        } catch (error) {
            await Chart.remove(project.namespace, releaseName).catch(() => {});
            throw error;
        }
    }

    static async get(actor: Actor, id: string) {
        const row = await Template.find(actor, id);

        const source = parseChartUrl(row.template.chart);
        const chart = await fetchChartValues(source).catch(() => ({ values: "" }));

        return {
            success: true,
            message: "Template retrieved successfully",
            data: { ...row.template, defaultValues: chart.values },
        };
    }

    static async update(actor: Actor, id: string, body: TemplateModel["updateBody"]) {
        const existing = await Template.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const values = assertValidValuesYaml(body.values);

        await db.update(template).set({ values }).where(eq(template.serviceId, id));

        existing.template.values = values;
        existing.template.updatedAt = new Date();

        const source = parseChartUrl(existing.template.chart);
        const chart = await fetchChartValues(source).catch(() => ({ values: "" }));

        return {
            success: true,
            message: "Template updated successfully",
            data: { ...existing.template, defaultValues: chart.values },
        };
    }

    static async deploy(actor: Actor, id: string) {
        const row = await Template.find(actor, id);
        await assertCanManage(actor, row.userId);

        await Chart.deploy({
            namespace: row.namespace,
            release: row.release,
            source: parseChartUrl(row.template.chart),
            values: row.template.values,
        });

        return {
            success: true,
            message: "Template deployment started",
        };
    }

    static async listDomains(actor: Actor, id: string) {
        const existing = await Template.find(actor, id);
        const domains = await Domain.list(existing.namespace, existing.release);

        return {
            success: true,
            message: "Domains retrieved successfully",
            data: domains,
        };
    }

    static async createDomain(actor: Actor, id: string, body: TemplateModel["createDomainBody"]) {
        const existing = await Template.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const ownerEmail = await getOrganizationOwnerEmail(actor.organizationId);
        const created = await Domain.create(existing.namespace, existing.release, body, ownerEmail);

        return {
            success: true,
            message: "Domain created successfully",
            data: created,
        };
    }

    static async updateDomain(actor: Actor, id: string, domainId: string, body: TemplateModel["updateDomainBody"]) {
        const existing = await Template.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const ownerEmail = await getOrganizationOwnerEmail(actor.organizationId);
        const updated = await Domain.update(existing.namespace, existing.release, domainId, body, ownerEmail);

        return {
            success: true,
            message: "Domain updated successfully",
            data: updated,
        };
    }

    static async deleteDomain(actor: Actor, id: string, domainId: string) {
        const existing = await Template.find(actor, id);
        await assertCanManage(actor, existing.userId);

        await Domain.remove(existing.namespace, existing.release, domainId);

        return {
            success: true,
            message: "Domain deleted successfully",
        };
    }
}
