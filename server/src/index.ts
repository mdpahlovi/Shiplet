import { app } from "./app";
import { Deployment } from "./modules/application/deployment";
import { Backup } from "./modules/database/backup";

app.listen(process.env.PORT ?? 4000);

void Deployment.reconcileRunning().catch((error) => {
    console.error("Failed to reconcile running deployments:", error);
});

Backup.startRetentionLoop();

console.log(`🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`);
console.log(`📚 OpenAPI is running at ${app.server?.hostname}:${app.server?.port}/openapi`);
