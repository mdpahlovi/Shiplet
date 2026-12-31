import { t, type UnwrapSchema } from "elysia";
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

export const TemplateModel = {
    template,
    params: ServiceModel.params,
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
    serviceResponse: ServiceModel.serviceResponse,
    templateResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: template,
    }),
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
