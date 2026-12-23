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

## Features

- **Build and Deploy:** Build applications in Kubernetes Jobs using an in-cluster BuildKit instance, then push the resulting images to an in-cluster registry. Deploy applications using Kubernetes Deployments with rolling updates.
- **Domains and Env:** Configure multiple domains and environment variables for each application. Supports Let's Encrypt HTTPS, path-based routing, and path-prefix stripping. Environment variables are injected at runtime.
- **Databases and Backups:** Deploy PostgreSQL, MySQL, MongoDB, and Redis databases using Helm charts managed by the Helm Controller. Schedule backups or trigger them manually to S3-compatible storage.
- **Monitoring:** Monitor projects and services through a dashboard with pod status, live logs, and web terminals for both pods and servers.
- **Remote Servers:** Add remote servers over SSH and register them as Kubernetes worker nodes. Monitor CPU, memory, disk, and network usage in real time.
- **Integrations:** Connect GitHub Apps, GitLab OAuth Apps, container registries, S3-compatible storage destinations, and SSH keys.

## How a Deployment Works

### Application

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/assets/deploy-application-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./.github/assets/deploy-application-light.svg" />
  <img alt="Shiplet application deployment flow" src="./.github/assets/deploy-application-light.svg" width="100%" />
</picture>

### Database

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/assets/deploy-database-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./.github/assets/deploy-database-light.svg" />
  <img alt="Shiplet database deployment and backup flow" src="./.github/assets/deploy-database-light.svg" width="100%" />
</picture>

## Tech Stack

| Workspace               | Stack                                                                                                       |
| :---------------------- | :---------------------------------------------------------------------------------------------------------- |
| [`client/`](./client)   | Bun, React, Rsbuild, TanStack Router, Query & Form, Tailwind CSS, Base UI / shadcn, Better Auth, `xterm.js` |
| [`server/`](./server)   | Bun, Elysia, Drizzle ORM, PostgreSQL, Better Auth, `@kubernetes/client-node`, `ssh2`, Nodemailer            |
| [`shiplet/`](./shiplet) | Helm chart for Shiplet, PostgreSQL, Cert-Manager ClusterIssuer, in-cluster BuildKit, and Registry + proxy   |

## Getting Started

### Prerequisites

- **Kubernetes**: A cluster with [Traefik](https://doc.traefik.io/traefik/getting-started/kubernetes/), [Cert-Manager](https://cert-manager.io/), and [Helm Controller](https://github.com/k3s-io/helm-controller).
- **Local Development**: [Bun](https://bun.sh), [Docker](https://www.docker.com), and [Minikube](https://minikube.sigs.k8s.io/docs/start) with the Kubernetes prerequisites above.

### Deploy to Kubernetes

Apply a `HelmChart` manifest (`shiplet.yaml`) managed by the [Helm Controller](https://github.com/k3s-io/helm-controller):

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: shiplet
---
apiVersion: helm.cattle.io/v1
kind: HelmChart
metadata:
  name: shiplet
  namespace: shiplet
spec:
  chart: oci://ghcr.io/mdpahlovi/charts/shiplet
  valuesContent: |-
    secret:
      emailFrom: "Shiplet <you@gmail.com>"
      emailUser: you@gmail.com
      emailPass: your-gmail-app-password
    clusterIssuer:
      email: you@gmail.com
    ingress:
      enabled: true
      host: shiplet.example.com
```

```bash
kubectl apply -f shiplet.yaml
```

Wait for Shiplet to start, then run the database migrations:

```bash
kubectl rollout status deployment/shiplet -n shiplet
kubectl exec -n shiplet deploy/shiplet -- ./migrate
```

Secrets (`BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`, PostgreSQL password, and registry credentials) are auto-generated on install and preserved across upgrades.

If you skip Ingress (`ingress.enabled: false`), forward the service locally instead:

```bash
kubectl -n shiplet port-forward svc/shiplet 3000:3000
```

See [`shiplet/values.yaml`](./shiplet/values.yaml) for all configuration options.
