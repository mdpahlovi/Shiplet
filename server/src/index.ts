import { app } from "./app";

app.listen(process.env.PORT ?? 4000);

console.log(`🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`);
console.log(`📚 OpenAPI is running at ${app.server?.hostname}:${app.server?.port}/openapi`);
