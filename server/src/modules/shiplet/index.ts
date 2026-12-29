import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { ShipletModel } from "./model";
import { Shiplet } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const shiplet = new Elysia({ name: "shiplet", prefix: "api/shiplet" })
    .use(auth)
    .get("/resources", (ctx) => Shiplet.getResource(getActor(ctx)), {
        auth: true,
        response: { 200: ShipletModel.resourceResponse, 404: errorResponse },
        detail: {
            tags: ["Shiplet"],
            summary: "Get shiplet runtime resources",
            description: "Lists Kubernetes pods and containers running for shiplet.",
        },
    })
    .get("/nodes", (ctx) => Shiplet.getNodes(getActor(ctx)), {
        auth: true,
        response: { 200: ShipletModel.nodesResponse, 403: errorResponse, 502: errorResponse },
        detail: {
            tags: ["Shiplet"],
            summary: "List cluster nodes",
            description: "Lists Kubernetes cluster nodes with their name, role, boot ID, and machine ID.",
        },
    })
    .get("/domain", (ctx) => Shiplet.getDomain(getActor(ctx)), {
        auth: true,
        response: { 200: ShipletModel.domainResponse, 403: errorResponse },
        detail: {
            tags: ["Shiplet"],
            summary: "Get Shiplet domain",
            description: "Retrieves the custom domain Ingress configured for the Shiplet dashboard.",
        },
    })
    .put("/domain", (ctx) => Shiplet.updateDomain(getActor(ctx), ctx.body), {
        auth: true,
        body: ShipletModel.updateDomainBody,
        response: { 200: ShipletModel.updateDomainResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Shiplet"],
            summary: "Save Shiplet domain",
            description: "Creates or updates the Kubernetes Ingress routing traffic to the Shiplet dashboard.",
        },
    })
    .delete("/domain", (ctx) => Shiplet.deleteDomain(getActor(ctx)), {
        auth: true,
        response: { 200: ShipletModel.deleteResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Shiplet"],
            summary: "Remove Shiplet domain",
            description: "Deletes the Kubernetes Ingress configured for the Shiplet dashboard.",
        },
    });
