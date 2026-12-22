<p align="center">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="./client/public/logo-dark.png" />
   <source media="(prefers-color-scheme: light)" srcset="./client/public/logo-light.png" />
   <img alt="Shiplet" src="./client/public/logo-light.png" width="240" />
 </picture>
</p>

<p align="center">
 <strong>An open-source, self-hosted Platform-as-a-Service (PaaS) for deploying applications and databases on your Kubernetes clusters.</strong>
</p>

## Tech Stack

| Workspace             | Stack                                                                                              |
| :-------------------- | :------------------------------------------------------------------------------------------------- |
| [`client/`](./client) | Bun, React, TanStack Router, Query & Form, Tailwind CSS, Base UI / shadcn, Better Auth, `xterm.js` |
| [`server/`](./server) | Bun, Elysia, Drizzle ORM, PostgreSQL, Better Auth, `@kubernetes/client-node`, `ssh2`, Nodemailer   |
| [`k8s/`](./k8s)       | Kubernetes manifests for Shiplet, PostgreSQL, in-cluster BuildKit and Registry + node proxy        |
