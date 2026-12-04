import { app } from "./app";
import { Deployment } from "./modules/service/deployment";

app.listen(process.env.PORT ?? 4000);

void Deployment.reconcileRunning().catch((error) => {
    console.error("Failed to reconcile running deployments:", error);
});

console.log(`🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`);
console.log(`📚 OpenAPI is running at ${app.server?.hostname}:${app.server?.port}/openapi`);
