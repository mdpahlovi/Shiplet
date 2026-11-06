import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import type { Compose } from '@/lib/api'
import { api } from '@/lib/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Code2, Globe, Layers, Rocket2, Setting2, TerminalSquare, Trash } from 'reicon-react'
import { DeploymentsPanel } from './deployments-panel'
import { DomainsPanel } from './domains-panel'
import { EnvPanel } from './env-panel'
import { LogViewer } from './log-viewer'

function extractComposeServices(yaml: string): string[] {
    const lines = yaml.split('\n')
    const found: string[] = []
    let inServices = false
    for (const raw of lines) {
        if (/^services\s*:/.test(raw)) {
            inServices = true
            continue
        }
        if (inServices && /^\S/.test(raw)) {
            inServices = false
        }
        if (inServices) {
            const match = /^ {2}([a-zA-Z0-9_-]+)\s*:/.exec(raw)
            if (match) found.push(match[1])
        }
    }
    return found
}

export function ComposeView({
    service,
    projectEnv,
    serverIp,
    onDeploy,
    isDeploying,
    onDeleted,
}: {
    service: Compose
    projectEnv?: string
    serverIp?: string
    onDeploy: () => void
    isDeploying?: boolean
    onDeleted: () => void
}) {
    const queryClient = useQueryClient()
    const [tab, setTab] = useState('compose')
    const [deleteOpen, setDeleteOpen] = useState(false)

    const [name, setName] = useState(service.name)
    const [description, setDescription] = useState(service.description)
    const [composePath, setComposePath] = useState(service.composePath)
    const [composeFile, setComposeFile] = useState(service.composeFile)

    const parsedServices = extractComposeServices(composeFile)

    const { data: runtimeLogs = [] } = useQuery({
        queryKey: ['service-logs', service.id],
        queryFn: () => api.services.logs(service.id, 120),
        enabled: tab === 'logs',
        refetchInterval: tab === 'logs' && service.status === 'running' ? 2000 : false,
    })

    const updateMutation = useMutation({
        mutationFn: (patch: Record<string, unknown>) => api.services.update(service.id, patch),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['service', service.id] })
            await queryClient.invalidateQueries({ queryKey: ['project', service.projectId] })
            toast.add({ type: 'success', title: 'Compose stack saved' })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to save compose stack' })
        },
    })

    const deleteMutation = useMutation({
        mutationFn: () => api.services.remove(service.id),
        onSuccess: () => {
            toast.add({ type: 'info', title: 'Compose stack deleted' })
            onDeleted()
        },
    })

    return (
        <>
            <Tabs value={tab} onValueChange={setTab} className="gap-4">
                <TabsList className="bg-card h-11 flex-wrap justify-start gap-1 rounded-xl p-1">
                    <TabsTrigger value="compose" className="rounded-lg px-3.5">
                        <Layers />
                        Compose File
                    </TabsTrigger>
                    <TabsTrigger value="environment" className="rounded-lg px-3.5">
                        <Code2 />
                        Environment
                    </TabsTrigger>
                    <TabsTrigger value="domains" className="rounded-lg px-3.5">
                        <Globe />
                        Domains ({service.domains.length})
                    </TabsTrigger>
                    <TabsTrigger value="deployments" className="rounded-lg px-3.5">
                        <Rocket2 />
                        Deployments
                    </TabsTrigger>
                    <TabsTrigger value="logs" className="rounded-lg px-3.5">
                        <TerminalSquare />
                        Logs
                    </TabsTrigger>
                    <TabsTrigger value="advanced" className="rounded-lg px-3.5">
                        <Setting2 />
                        Danger Zone
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="compose">
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle className="text-base font-semibold">Docker Compose Definition</CardTitle>
                                <CardDescription>
                                    Define multi-container services, networks and persistent volumes using standard Compose syntax.
                                </CardDescription>
                            </div>
                            <CardAction>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {parsedServices.map((s) => (
                                        <Badge key={s} variant="secondary" className="font-mono">
                                            {s}
                                        </Badge>
                                    ))}
                                </div>
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            <FieldGroup>
                                <div className="grid gap-3 sm:grid-cols-3">
                                    <Field>
                                        <FieldLabel htmlFor="cmp-name">Stack Name</FieldLabel>
                                        <Input id="cmp-name" value={name} onChange={(e) => setName(e.target.value)} />
                                    </Field>
                                    <Field>
                                        <FieldLabel htmlFor="cmp-path">Compose File Path</FieldLabel>
                                        <Input
                                            id="cmp-path"
                                            value={composePath}
                                            onChange={(e) => setComposePath(e.target.value)}
                                            className="font-mono text-xs"
                                        />
                                    </Field>
                                    <Field>
                                        <FieldLabel htmlFor="cmp-desc">Description</FieldLabel>
                                        <Input id="cmp-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
                                    </Field>
                                </div>

                                <Field>
                                    <FieldLabel htmlFor="cmp-yaml">docker-compose.yml</FieldLabel>
                                    <Textarea
                                        id="cmp-yaml"
                                        value={composeFile}
                                        onChange={(e) => setComposeFile(e.target.value)}
                                        rows={16}
                                        className="font-mono text-xs leading-relaxed"
                                    />
                                </Field>
                            </FieldGroup>
                        </CardContent>
                        <CardFooter className="border-border justify-between border-t">
                            <span className="text-muted-foreground text-xs">
                                Detected {parsedServices.length} {parsedServices.length === 1 ? 'service' : 'services'} in stack
                            </span>
                            <div className="flex gap-2">
                                <Button
                                    variant="outline"
                                    onClick={() =>
                                        updateMutation.mutate({
                                            name: name.trim(),
                                            description: description.trim(),
                                            composePath: composePath.trim() || 'docker-compose.yml',
                                            composeFile,
                                        })
                                    }
                                    disabled={updateMutation.isPending}
                                >
                                    Save Compose File
                                </Button>
                                <Button
                                    onClick={async () => {
                                        await updateMutation.mutateAsync({
                                            name: name.trim(),
                                            description: description.trim(),
                                            composePath: composePath.trim() || 'docker-compose.yml',
                                            composeFile,
                                        })
                                        onDeploy()
                                    }}
                                    disabled={updateMutation.isPending || isDeploying}
                                >
                                    <Rocket2 data-icon="inline-start" />
                                    Save & Deploy
                                </Button>
                            </div>
                        </CardFooter>
                    </Card>
                </TabsContent>

                <TabsContent value="environment">
                    <EnvPanel
                        env={service.env}
                        inheritedEnv={projectEnv}
                        onSave={(env) => updateMutation.mutate({ env })}
                        isSaving={updateMutation.isPending}
                    />
                </TabsContent>

                <TabsContent value="domains">
                    <DomainsPanel serviceId={service.id} appName={service.appName} domains={service.domains} serverIp={serverIp} />
                </TabsContent>

                <TabsContent value="deployments">
                    <DeploymentsPanel serviceId={service.id} onDeploy={onDeploy} isDeploying={isDeploying} />
                </TabsContent>

                <TabsContent value="logs">
                    <LogViewer
                        title={`Stack Logs — ${service.appName}`}
                        lines={runtimeLogs}
                        isStreaming={service.status === 'running'}
                    />
                </TabsContent>

                <TabsContent value="advanced">
                    <Card className="border-destructive/30">
                        <CardHeader>
                            <div>
                                <CardTitle className="text-destructive text-base font-semibold">Danger Zone</CardTitle>
                                <CardDescription>
                                    Runs <code className="font-mono">docker compose down -v</code> and deletes all stack containers and
                                    volumes.
                                </CardDescription>
                            </div>
                            <CardAction>
                                <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
                                    <Trash data-icon="inline-start" />
                                    Delete Compose Stack
                                </Button>
                            </CardAction>
                        </CardHeader>
                    </Card>
                </TabsContent>
            </Tabs>

            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {service.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will tear down all containers and volumes in <code className="font-mono">{service.appName}</code>.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => deleteMutation.mutate()}>
                            Delete Stack
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
