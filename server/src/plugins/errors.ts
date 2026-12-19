import { Elysia } from "elysia";
import { HttpError } from "../lib/errors";

export const errors = new Elysia({ name: "errors" }).onError({ as: "global" }, ({ code, error, set, request }) => {
    let status = 500;
    let response = {
        code: "INTERNAL_ERROR",
        message: "Something went wrong",
        details: undefined as unknown,
    };

    if (error instanceof HttpError) {
        status = error.status;
        response = {
            code: error.code,
            message: error.message,
            details: error.details,
        };
    } else if (code === "VALIDATION") {
        status = 422;
        const details = error.all.map((e) => ({
            path: e.path,
            message: typeof e.schema?.error === "string" && e.schema.error ? e.schema.error : (e.summary ?? e.message),
        }));
        response = {
            code: "VALIDATION_ERROR",
            message: details[0]?.message || "Invalid request",
            details,
        };
    } else if (code === "NOT_FOUND") {
        status = 404;
        response = {
            code: "ROUTE_NOT_FOUND",
            message: "Route not found",
            details: undefined,
        };
    } else if (code === "PARSE") {
        status = 400;
        response = {
            code: "INVALID_BODY",
            message: "Malformed request body",
            details: undefined,
        };
    }

    console.error(`[${status}] ${request.method} ${request.url}`, error);

    set.status = status;
    return response;
});
