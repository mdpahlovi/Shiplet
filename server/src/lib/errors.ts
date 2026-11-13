export class HttpError extends Error {
    constructor(
        public status: number,
        public code: string,
        message: string,
        public details?: unknown,
    ) {
        super(message);
    }
}

export class BadRequest extends HttpError {
    constructor(message = "Bad request", details?: unknown) {
        super(400, "BAD_REQUEST", message, details);
    }
}
export class Unauthorized extends HttpError {
    constructor(message = "Unauthorized") {
        super(401, "UNAUTHORIZED", message);
    }
}
export class Forbidden extends HttpError {
    constructor(message = "Forbidden") {
        super(403, "FORBIDDEN", message);
    }
}
export class NotFound extends HttpError {
    constructor(message = "Resource not found") {
        super(404, "RESOURCE_NOT_FOUND", message);
    }
}
export class Conflict extends HttpError {
    constructor(message = "Conflict") {
        super(409, "CONFLICT", message);
    }
}
