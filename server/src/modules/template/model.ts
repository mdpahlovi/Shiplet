import { t, type UnwrapSchema } from "elysia";
import { ServiceModel } from "../service/model";

export const TemplateModel = {
    params: ServiceModel.params,
    createBody: t.Object({
        projectId: t.String({ minLength: 1 }),
        name: ServiceModel.name,
        chart: t.String({ minLength: 1, maxLength: 2048 }),
        description: t.Optional(ServiceModel.description),
    }),
    serviceResponse: ServiceModel.serviceResponse,
} as const;

export type TemplateModel = {
    [k in keyof typeof TemplateModel]: UnwrapSchema<(typeof TemplateModel)[k]>;
};
