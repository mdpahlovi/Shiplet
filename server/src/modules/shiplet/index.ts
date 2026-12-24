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
    });
