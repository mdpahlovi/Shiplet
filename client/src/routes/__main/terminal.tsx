import { PageHeader } from '@/components/layout/page-header'
import { PodTerminal } from '@/components/terminal/pod-terminal'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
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
import { servicesApi, shipletApi, type TerminalShell } from '@/lib/api'
import { podStatusBadgeClass, resolveContainerSelection, resolvePodSelection } from '@/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Terminal } from 'lucide-react'
import { useEffect, useState } from 'react'

export const Route = createFileRoute('/__main/terminal')({
    component: TerminalPage,
})

const SHELL_OPTIONS: Array<{ value: TerminalShell; label: string }> = [
    { value: 'auto', label: 'Auto (bash / sh)' },
    { value: '/bin/bash', label: '/bin/bash' },
    { value: '/bin/sh', label: '/bin/sh' },
]

function TerminalPage() {
    const [selectedServiceId, setSelectedServiceId] = useState<string | undefined>()
    const [selectedPodName, setSelectedPodName] = useState<string | undefined>()
    const [selectedContainer, setSelectedContainer] = useState<string | undefined>()
    const [shell, setShell] = useState<TerminalShell>('auto')

    const { data: shipletResourceData, isLoading: shipletResourcesLoading } = useQuery({
        queryKey: ['shiplet-resource'],
        queryFn: () => shipletApi.resource(),
        enabled: !selectedServiceId,
    })

    const { data: servicesData, isLoading: servicesLoading } = useQuery({
        queryKey: ['services', '', 1],
        queryFn: () => servicesApi.list({ limit: 60 }),
    })
    const services = servicesData?.data.data ?? []

    const { data: serviceResourceData, isLoading: serviceResourcesLoading } = useQuery({
        queryKey: ['service-resource', selectedServiceId],
        queryFn: () => servicesApi.resource(selectedServiceId!),
        enabled: Boolean(selectedServiceId),
    })

    const resourcesLoading = selectedServiceId ? serviceResourcesLoading : shipletResourcesLoading

    const pods = selectedServiceId ? (serviceResourceData?.data.data.pods ?? []) : (shipletResourceData?.data.data.pods ?? [])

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

    const serviceOptions = services.reduce<Record<string, { label: string; value: string }[]>>((groups, service) => {
        ;(groups[service.namespace] ??= []).push({
            label: service.releaseName,
            value: service.id,
        })
        return groups
    }, {})

    return (
        <>
            <PageHeader title="Terminal" subtitle="Open an interactive shell inside Shiplet or service pods." />

            <Card>
                <CardContent className="md:flex-row">
                    <Field className="min-w-0 md:flex-1">
                        <FieldLabel>Service</FieldLabel>
                        <Select
                            items={Object.values(serviceOptions).flat()}
                            value={selectedServiceId ?? null}
                            onValueChange={(value) => {
                                setSelectedServiceId(value ?? undefined)
                                setSelectedPodName(undefined)
                                setSelectedContainer(undefined)
                            }}
                            disabled={servicesLoading || services.length === 0}
                        >
                            <SelectTrigger size="sm" className="w-full">
                                <SelectValue placeholder="Default (shiplet)" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem>Default (shiplet)</SelectItem>
                                {Object.entries(serviceOptions).map(([namespace, options]) => (
                                    <SelectGroup key={namespace}>
                                        <SelectLabel>{namespace}</SelectLabel>
                                        {options.map((option) => (
                                            <SelectItem key={option.value} value={option.value}>
                                                {option.label}
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>

                    <Field className="min-w-0 md:flex-1">
                        <FieldLabel>Pod</FieldLabel>
                        <Select
                            value={activePodName ?? null}
                            onValueChange={(value) => {
                                if (value) {
                                    setSelectedPodName(value)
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
                                    <SelectValue placeholder={pods.length === 0 ? 'No pods found' : 'Select pod'}>
                                        {(value) => {
                                            const pod = pods.find((p) => p.name === value)
                                            if (!pod) return value ?? (pods.length === 0 ? 'No pods found' : 'Select pod')
                                            return (
                                                <span className="flex items-center gap-2">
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
                        <Field className="min-w-0 md:flex-1">
                            <FieldLabel>Container</FieldLabel>
                            <Select
                                value={activeContainer ?? null}
                                onValueChange={(value) => {
                                    if (value) setSelectedContainer(value)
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

                    <Field className="md:w-40 md:shrink-0">
                        <FieldLabel>Shell</FieldLabel>
                        <Select
                            value={shell}
                            onValueChange={(value) => {
                                if (value) setShell(value)
                            }}
                        >
                            <SelectTrigger size="sm" className="w-full">
                                <SelectValue placeholder="Shell">
                                    {(value) => SHELL_OPTIONS.find((opt) => opt.value === value)?.label ?? value}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    <SelectLabel>Shell</SelectLabel>
                                    {SHELL_OPTIONS.map((opt) => (
                                        <SelectItem key={opt.value} value={opt.value}>
                                            {opt.label}
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                    </Field>
                </CardContent>
            </Card>

            {activePodName && activeContainer ? (
                <PodTerminal serviceId={selectedServiceId} podName={activePodName} container={activeContainer} shell={shell} />
            ) : (
                <Empty className="min-h-112 border">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <Terminal />
                        </EmptyMedia>
                        <EmptyTitle>Select a pod to open a terminal</EmptyTitle>
                        <EmptyDescription>Choose a pod and container above to start an interactive shell session.</EmptyDescription>
                    </EmptyHeader>
                </Empty>
            )}
        </>
    )
}
