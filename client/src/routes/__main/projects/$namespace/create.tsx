import { PageHeader } from '@/components/layout/page-header'
import { CreateApplicationForm } from '@/components/projects/create-application-form'
import { CreateDatabaseForm } from '@/components/projects/create-database-form'
import { CreateTemplateForm } from '@/components/projects/create-template-form'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { projectsApi } from '@/lib/api'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { CpuBolt, Database, Grid2 } from 'reicon-react'
import { z } from 'zod'

const SERVICE_KINDS = ['application', 'database', 'template'] as const

type ServiceKind = (typeof SERVICE_KINDS)[number]

const createServiceSearchSchema = z.object({
    kind: z.enum(SERVICE_KINDS).optional().catch(undefined),
})

export const Route = createFileRoute('/__main/projects/$namespace/create')({
    validateSearch: createServiceSearchSchema,
    component: CreateServicePage,
})

function CreateServicePage() {
    const { namespace } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const kind = search.kind ?? 'application'

    const { data: projectData, isLoading: projectLoading } = useQuery({
        queryKey: ['project', namespace],
        queryFn: () => projectsApi.get(namespace),
    })
    const project = projectData?.data.data

    function setKind(nextKind: ServiceKind) {
        if (!SERVICE_KINDS.includes(nextKind)) return
        void navigate({ search: { kind: nextKind }, replace: true })
    }

    if (projectLoading || !project) {
        return (
            <>
                <div className="flex h-12 flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-4">
                        <Skeleton className="size-10 rounded-full" />
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-5 w-32" />
                            <Skeleton className="h-3.5 w-64" />
                        </div>
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-10 w-80 rounded-2xl" />
                    <Skeleton className="h-96 w-full rounded-lg" />
                </div>
            </>
        )
    }

    return (
        <>
            <PageHeader
                back={{ to: '/projects/$namespace', params: { namespace } }}
                title="Create Service"
                subtitle={`Deploy a new service into ${project.name}.`}
            />

            <Tabs value={kind} onValueChange={setKind}>
                <TabsList>
                    <TabsTrigger value="application">
                        <CpuBolt />
                        Application
                    </TabsTrigger>
                    <TabsTrigger value="database">
                        <Database />
                        Database
                    </TabsTrigger>
                    <TabsTrigger value="template">
                        <Grid2 />
                        Template
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="application">
                    <CreateApplicationForm projectId={project.id} namespace={namespace} />
                </TabsContent>
                <TabsContent value="database">
                    <CreateDatabaseForm projectId={project.id} namespace={namespace} />
                </TabsContent>
                <TabsContent value="template">
                    <CreateTemplateForm projectId={project.id} namespace={namespace} />
                </TabsContent>
            </Tabs>
        </>
    )
}
