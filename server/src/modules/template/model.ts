import { t, type UnwrapSchema } from "elysia";
import { ServiceModel } from "../service/model";

export const TemplateModel = {
    params: ServiceModel.params,
    createBody: t.Object({
        projectId: t.String({ minLength: 1 }),
        name: ServiceModel.name,
        chart: t.String({ minLength: 1, maxLength: 2048 }),
        values: t.String(),
        description: t.Optional(ServiceModel.description),
    }),
    valuesBody: t.Object({
        chart: t.String({ minLength: 1, maxLength: 2048 }),
    }),
    serviceResponse: ServiceModel.serviceResponse,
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
