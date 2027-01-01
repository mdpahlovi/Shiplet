import { PageHeader } from '@/components/layout/page-header'
import { ApplicationView } from '@/components/services/application-view'
import { DatabaseView } from '@/components/services/database-view'
import { TemplateView } from '@/components/services/template-view'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, Service } from '@/lib/api'
import { applicationsApi, servicesApi, templatesApi } from '@/lib/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Rocket } from 'lucide-react'
import { z } from 'zod'

const VALID_TABS = ['general', 'environment', 'domains', 'deployments', 'connection', 'instance', 'logs', 'backups', 'advanced'] as const
type ServiceTab = (typeof VALID_TABS)[number]

const TABS_BY_KIND = new Map<Service['kind'], Set<string>>([
    ['application', new Set(['general', 'environment', 'domains', 'deployments', 'instance', 'logs', 'advanced'])],
    ['database', new Set(['connection', 'instance', 'logs', 'backups', 'advanced'])],
    ['template', new Set(['general', 'environment', 'domains', 'instance', 'logs', 'advanced'])],
])

const serviceSearchSchema = z.object({
    tab: z.enum(VALID_TABS).optional().catch(undefined),
})

export const Route = createFileRoute('/__main/projects/$namespace/$release')({
    validateSearch: serviceSearchSchema,
    component: ServiceDetailPage,
})

function ServiceDetailPage() {
    const { namespace, release } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const queryClient = useQueryClient()

    const { data: serviceData, isLoading } = useQuery({
        queryKey: ['service', namespace, release],
        queryFn: () => servicesApi.get(namespace, release),
    })
    const service = serviceData?.data.data

    const validTabs = (service && TABS_BY_KIND.get(service.kind)) ?? new Set<string>()
    const defaultTab = validTabs.values().next().value ?? null
    const tab = search.tab && validTabs.has(search.tab) ? search.tab : defaultTab

    function setTab(nextTab: string) {
        if (!validTabs.has(nextTab)) return
        void navigate({
            search: nextTab === defaultTab ? {} : { tab: nextTab as ServiceTab },
            replace: true,
        })
    }

    const deployMutation = useMutation({
        mutationFn: (service: Service) => {
            if (service.kind === 'application') {
                return applicationsApi.deploy(service.id)
            } else {
                return templatesApi.deploy(service.id)
            }
        },
        onSuccess: async (response, service) => {
            if (service.kind === 'application') {
                await queryClient.invalidateQueries({ queryKey: ['service-deployments', service.id] })
                setTab('deployments')
            } else {
                await queryClient.invalidateQueries({ queryKey: ['service-resource', service.id] })
                setTab('instance')
            }
            toast.add({
                type: 'success',
                title: 'Deployment started',
                description: response.data.message,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to trigger deployment',
                description: error.message,
            })
        },
    })

    if (isLoading || !service) {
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
                <div className="flex flex-1 flex-col gap-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="flex-1" />
                </div>
            </>
        )
    }

    return (
        <>
            <PageHeader
                back={{ to: '/projects/$namespace', params: { namespace } }}
                title={service.name}
                subtitle={service.description || `Manage this ${service.kind} service.`}
                actions={
                    service.kind !== 'database' && service.canManage ? (
                        <Button onClick={() => deployMutation.mutate(service)} disabled={deployMutation.isPending}>
                            {deployMutation.isPending ? <Spinner data-icon="inline-start" /> : <Rocket data-icon="inline-start" />}
                            {deployMutation.isPending ? 'Deploying...' : 'Deploy'}
                        </Button>
                    ) : null
                }
            />

            {service.kind === 'application' ? (
                <ApplicationView
                    service={service}
                    onDeleted={() => void navigate({ to: '/projects/$namespace', params: { namespace } })}
                    tab={tab}
                    onTabChange={setTab}
                />
            ) : service.kind === 'database' ? (
                <DatabaseView
                    service={service}
                    onDeleted={() => void navigate({ to: '/projects/$namespace', params: { namespace } })}
                    tab={tab}
                    onTabChange={setTab}
                />
            ) : (
                <TemplateView
                    service={service}
                    onDeleted={() => void navigate({ to: '/projects/$namespace', params: { namespace } })}
                    tab={tab}
                    onTabChange={setTab}
                />
            )}
        </>
    )
}
