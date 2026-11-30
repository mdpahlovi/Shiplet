import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import type { Service } from '@/lib/api'
import { servicesApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PodLogs } from './pod-logs'
import { resolveContainerSelection, resolvePodSelection } from './utils'

function podStatusBadgeClass(status: string): string {
    const normalized = status.toLowerCase()
    if (normalized === 'running' || normalized === 'ready' || normalized === 'completed' || normalized === 'succeeded') {
        return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
    }
    if (
        normalized.includes('error') ||
        normalized.includes('fail') ||
        normalized.includes('crash') ||
        normalized.includes('oom') ||
        normalized.includes('backoff') ||
        normalized === 'terminating'
    ) {
        return 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20'
    }
    if (normalized.includes('init') || normalized.includes('pending') || normalized.includes('creating')) {
        return 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20'
    }
    return 'bg-muted text-muted-foreground border-border'
}

export function ServiceLogs({ service }: { service: Service }) {
    const [selectedPodName, setSelectedPodName] = useState<string | undefined>()
    const [selectedContainer, setSelectedContainer] = useState<string | undefined>()

    const {
        data: resourceData,
        isLoading: resourcesLoading,
        isFetching: resourcesFetching,
        refetch: refetchResources,
    } = useQuery({
        queryKey: ['service-resource', service.id],
        queryFn: () => servicesApi.resource(service.id),
        refetchInterval: 5000,
    })
    const pods = resourceData?.data.data.pods ?? []

    useEffect(() => {
        setSelectedPodName((prev) => resolvePodSelection(prev, pods))
    }, [pods])

    const activePodName = resolvePodSelection(selectedPodName, pods)
    const activePod = pods.find((p) => p.name === activePodName)

    useEffect(() => {
        setSelectedContainer((prev) => resolveContainerSelection(prev, activePod))
    }, [activePod])

    const activeContainer = resolveContainerSelection(selectedContainer, activePod)
    const totalContainers = (activePod?.containers.length ?? 0) + (activePod?.initContainers.length ?? 0)

    return (
        <Card>
            <CardHeader>
                <CardTitle>Logs</CardTitle>
                <CardDescription>
                    Watch the container stdout/stderr logs of <code className="font-mono">{service.releaseName}</code> in real time.
                </CardDescription>
                <CardAction>
                    <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => void refetchResources()}
                        disabled={resourcesFetching}
                        title="Refresh pod list"
                    >
                        <RefreshCw data-icon="inline-start" className={cn('size-3.5', resourcesFetching && 'animate-spin')} />
                        Refresh pods
                    </Button>
                </CardAction>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
                <div className={cn('grid gap-2', totalContainers > 1 ? 'sm:grid-cols-[1fr_16rem]' : 'grid-cols-1')}>
                    <Field>
                        <FieldLabel>Select a pod to view logs</FieldLabel>
                        <Select
                            value={activePodName ?? null}
                            onValueChange={(val) => {
                                if (val) {
                                    setSelectedPodName(val)
                                    setSelectedContainer(undefined)
                                }
                            }}
                            disabled={resourcesLoading || pods.length === 0}
                        >
                            <SelectTrigger size="sm" className="w-full">
                                {resourcesLoading ? (
                                    <div className="text-muted-foreground flex items-center gap-2 text-sm">
                                        <Spinner className="size-3.5" />
                                        <span>Loading pods...</span>
                                    </div>
                                ) : (
                                    <SelectValue placeholder={pods.length === 0 ? 'No running pods found' : 'Select a pod'}>
                                        {(val) => {
                                            const pod = pods.find((p) => p.name === val)
                                            if (!pod) return val ?? (pods.length === 0 ? 'No running pods found' : 'Select a pod')
                                            return (
                                                <span className="flex items-center gap-2 truncate">
                                                    <span>{pod.name}</span>
                                                    <Badge variant="outline" className={podStatusBadgeClass(pod.status)}>
                                                        {pod.status}
                                                    </Badge>
                                                    <span className="text-muted-foreground">
                                                        ({pod.ready.ready}/{pod.ready.total})
                                                    </span>
                                                </span>
                                            )
                                        }}
                                    </SelectValue>
                                )}
                            </SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    {pods.map((pod) => (
                                        <SelectItem key={pod.name} value={pod.name}>
                                            <span>{pod.name}</span>
                                            <Badge variant="outline" className={podStatusBadgeClass(pod.status)}>
                                                {pod.status}
                                            </Badge>
                                            <span className="text-muted-foreground">
                                                ({pod.ready.ready}/{pod.ready.total})
                                            </span>
                                        </SelectItem>
                                    ))}
                                    <SelectLabel>Pods ({pods.length})</SelectLabel>
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                    </Field>

                    {totalContainers > 1 && activePod ? (
                        <Field>
                            <FieldLabel>Container</FieldLabel>
                            <Select
                                value={activeContainer ?? null}
                                onValueChange={(val) => {
                                    if (val) setSelectedContainer(val)
                                }}
                            >
                                <SelectTrigger size="sm" className="w-full">
                                    <SelectValue placeholder="Select container" />
                                </SelectTrigger>
                                <SelectContent>
                                    {activePod.containers.length > 0 ? (
                                        <SelectGroup>
                                            <SelectLabel>Containers ({activePod.containers.length})</SelectLabel>
                                            {activePod.containers.map((c) => (
                                                <SelectItem key={c} value={c}>
                                                    {c}
                                                </SelectItem>
                                            ))}
                                        </SelectGroup>
                                    ) : null}
                                    {activePod.containers.length > 0 && activePod.initContainers.length > 0 ? <SelectSeparator /> : null}
                                    {activePod.initContainers.length > 0 ? (
                                        <SelectGroup>
                                            <SelectLabel>Init Containers ({activePod.initContainers.length})</SelectLabel>
                                            {activePod.initContainers.map((c) => (
                                                <SelectItem key={c} value={c}>
                                                    {c}
                                                </SelectItem>
                                            ))}
                                        </SelectGroup>
                                    ) : null}
                                </SelectContent>
                            </Select>
                        </Field>
                    ) : null}
                </div>

                <PodLogs
                    serviceId={service.id}
                    releaseName={service.releaseName}
                    podName={activePodName}
                    container={activeContainer}
                    podStatus={activePod?.status}
                />
            </CardContent>
        </Card>
    )
}
