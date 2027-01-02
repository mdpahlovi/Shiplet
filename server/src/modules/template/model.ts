import { t, type UnwrapSchema } from "elysia";
import { DIRECTORY_PATH_PATTERN, DOMAIN_PATTERN } from "../../lib/patterns";
import { ServiceModel } from "../service/model";

const template = t.Object({
    id: t.String(),
    serviceId: t.String(),
    chart: t.String(),
    values: t.String(),
    defaultValues: t.String(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

const domain = t.Object({
    id: t.String(),
    host: t.String(),
    path: t.String(),
    service: t.String(),
    port: t.Number(),
    https: t.Boolean(),
    stripPath: t.Boolean(),
    createdAt: t.Date(),
});

const domainBody = t.Object({
    host: t.String({
        minLength: 1,
        maxLength: 253,
        pattern: DOMAIN_PATTERN.source,
        error: "Invalid domain, e.g. app.example.com",
    }),
    path: t.String({
        minLength: 1,
        maxLength: 255,
        pattern: DIRECTORY_PATH_PATTERN.source,
        default: "/",
        error: "Invalid path. Must start with '/'",
    }),
    service: t.String({
        minLength: 1,
        maxLength: 63,
        pattern: "^[a-z0-9]([-a-z0-9]*[a-z0-9])?$",
        error: "Invalid service name",
    }),
    port: t.Integer({ minimum: 1, maximum: 65535 }),
    https: t.Boolean({ default: true }),
    stripPath: t.Boolean({ default: false }),
});

export const TemplateModel = {
    template,
    params: ServiceModel.params,
    domainParams: t.Object({ id: t.String(), domainId: t.String() }),
    createBody: t.Object({
        projectId: t.String({ minLength: 1 }),
        name: ServiceModel.name,
        chart: t.String({ minLength: 1, maxLength: 2048 }),
        values: t.String(),
        description: t.Optional(ServiceModel.description),
    }),
    updateBody: t.Object({
        values: t.String(),
    }),
    valuesBody: t.Object({
        chart: t.String({ minLength: 1, maxLength: 2048 }),
    }),
    createDomainBody: domainBody,
    updateDomainBody: domainBody,
    serviceResponse: ServiceModel.serviceResponse,
    templateResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: template,
    }),
    domainResponse: t.Object({ success: t.Boolean(), message: t.String(), data: domain }),
    domainListResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(domain) }),
    deleteResponse: ServiceModel.deleteResponse,
    deployResponse: t.Object({ success: t.Boolean(), message: t.String() }),
    valuesResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({
            name: t.String(),
            values: t.String(),
            version: t.String(),
        }),
    }),
} as const;

export type TemplateModel = {
    [k in keyof typeof TemplateModel]: UnwrapSchema<(typeof TemplateModel)[k]>;
};
