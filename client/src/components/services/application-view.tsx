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
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/toast'
import type { Application, BuildType, PortMapping, SourceType } from '@/lib/api'
import { api } from '@/lib/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Code2, CpuBolt, Globe, Plus, Rocket2, Setting2, TerminalSquare, Trash } from 'reicon-react'
import { DeploymentsPanel } from './deployments-panel'
import { DomainsPanel } from './domains-panel'
import { EnvPanel } from './env-panel'
import { LogViewer } from './log-viewer'

export function ApplicationView({
    service,
    projectEnv,
    serverIp,
    onDeploy,
    isDeploying,
    onDeleted,
}: {
    service: Application
    projectEnv?: string
    serverIp?: string
    onDeploy: () => void
    isDeploying?: boolean
    onDeleted: () => void
}) {
    const queryClient = useQueryClient()
    const [tab, setTab] = useState('general')
    const [deleteOpen, setDeleteOpen] = useState(false)

    // Source & Build state
    const [name, setName] = useState(service.name)
    const [description, setDescription] = useState(service.description)
    const [sourceType, setSourceType] = useState<SourceType>(service.source.type)
    const [repository, setRepository] = useState(service.source.repository)
    const [branch, setBranch] = useState(service.source.branch)
    const [buildPath, setBuildPath] = useState(service.source.buildPath)
    const [image, setImage] = useState(service.source.image)
    const [autoDeploy, setAutoDeploy] = useState(service.autoDeploy)

    const [buildType, setBuildType] = useState<BuildType>(service.build.type)
    const [dockerfilePath, setDockerfilePath] = useState(service.build.dockerfilePath)
    const [publishDirectory, setPublishDirectory] = useState(service.build.publishDirectory)
    const [buildCommand, setBuildCommand] = useState(service.build.buildCommand)
    const [startCommand, setStartCommand] = useState(service.build.startCommand)

    // Advanced state
    const [cpuLimit, setCpuLimit] = useState(service.resources.cpuLimit ? String(service.resources.cpuLimit) : '')
    const [memoryLimit, setMemoryLimit] = useState(service.resources.memoryLimit ? String(service.resources.memoryLimit) : '')
    const [replicas, setReplicas] = useState(String(service.resources.replicas || 1))
    const [healthCheckPath, setHealthCheckPath] = useState(service.healthCheckPath || '/')
    const [ports, setPorts] = useState<PortMapping[]>(service.ports)
    const [newPubPort, setNewPubPort] = useState('')
    const [newTargetPort, setNewTargetPort] = useState('')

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
            toast.add({ type: 'success', title: 'Configuration saved' })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to save configuration' })
        },
    })

    const deleteMutation = useMutation({
        mutationFn: () => api.services.remove(service.id),
        onSuccess: () => {
            toast.add({ type: 'info', title: 'Application deleted' })
            onDeleted()
        },
    })

    function handleSaveGeneral(e: React.FormEvent) {
        e.preventDefault()
        updateMutation.mutate({
            name: name.trim(),
            description: description.trim(),
            autoDeploy,
            source: {
                type: sourceType,
                repository: repository.trim(),
                branch: branch.trim() || 'main',
                buildPath: buildPath.trim() || '/',
                image: image.trim(),
            },
            build: {
                type: buildType,
                dockerfilePath: dockerfilePath.trim() || 'Dockerfile',
                publishDirectory: publishDirectory.trim(),
                buildCommand: buildCommand.trim(),
                startCommand: startCommand.trim(),
            },
        })
    }

    function handleSaveAdvanced(e: React.FormEvent) {
        e.preventDefault()
        updateMutation.mutate({
            healthCheckPath: healthCheckPath.trim() || '/',
            ports,
            resources: {
                cpuLimit: cpuLimit ? Number(cpuLimit) : null,
                memoryLimit: memoryLimit ? Number(memoryLimit) : null,
                replicas: Math.max(1, Number(replicas) || 1),
            },
        })
    }

    function addPortMapping() {
        const pub = Number(newPubPort)
        const target = Number(newTargetPort)
        if (!pub || !target) return
        setPorts((prev) => [
            ...prev,
            { id: `prt_${Date.now()}`, published: pub, target, protocol: 'tcp' },
        ])
        setNewPubPort('')
        setNewTargetPort('')
    }

    return (
        <>
            <Tabs value={tab} onValueChange={setTab} className="gap-4">
                <TabsList className="bg-card h-11 flex-wrap justify-start gap-1 rounded-xl p-1">
                    <TabsTrigger value="general" className="rounded-lg px-3.5">
                        <CpuBolt />
                        General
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
                        Advanced
                    </TabsTrigger>
                </TabsList>

                {/* General tab */}
                <TabsContent value="general">
                    <form onSubmit={handleSaveGeneral} className="flex flex-col gap-4">
                        <div className="grid gap-4 lg:grid-cols-2">
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base font-semibold">Source & Repository</CardTitle>
                                    <CardDescription>Configure where Shiplet pulls your application source or image.</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <FieldGroup>
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <Field>
                                                <FieldLabel htmlFor="app-name">Service Name</FieldLabel>
                                                <Input id="app-name" value={name} onChange={(e) => setName(e.target.value)} required />
                                            </Field>
                                            <Field>
                                                <FieldLabel>Source Provider</FieldLabel>
                                                <Select value={sourceType} onValueChange={(v) => v && setSourceType(v as SourceType)}>
                                                    <SelectTrigger>
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectGroup>
                                                            <SelectItem value="github">GitHub App</SelectItem>
                                                            <SelectItem value="git">Custom Git Repository</SelectItem>
                                                            <SelectItem value="docker">Docker Registry Image</SelectItem>
                                                        </SelectGroup>
                                                    </SelectContent>
                                                </Select>
                                            </Field>
                                        </div>

                                        {sourceType === 'docker' ? (
                                            <Field>
                                                <FieldLabel htmlFor="app-image">Docker Image & Tag</FieldLabel>
                                                <Input
                                                    id="app-image"
                                                    value={image}
                                                    onChange={(e) => setImage(e.target.value)}
                                                    placeholder="ghcr.io/owner/app:latest"
                                                    className="font-mono text-xs"
                                                />
                                            </Field>
                                        ) : (
                                            <>
                                                <Field>
                                                    <FieldLabel htmlFor="app-repo">Repository</FieldLabel>
                                                    <Input
                                                        id="app-repo"
                                                        value={repository}
                                                        onChange={(e) => setRepository(e.target.value)}
                                                        placeholder="owner/repo"
                                                        className="font-mono text-xs"
                                                    />
                                                </Field>
                                                <div className="grid gap-3 sm:grid-cols-2">
                                                    <Field>
                                                        <FieldLabel htmlFor="app-branch">Branch</FieldLabel>
                                                        <Input
                                                            id="app-branch"
                                                            value={branch}
                                                            onChange={(e) => setBranch(e.target.value)}
                                                            placeholder="main"
                                                            className="font-mono text-xs"
                                                        />
                                                    </Field>
                                                    <Field>
                                                        <FieldLabel htmlFor="app-build-path">Build Context Path</FieldLabel>
                                                        <Input
                                                            id="app-build-path"
                                                            value={buildPath}
                                                            onChange={(e) => setBuildPath(e.target.value)}
                                                            placeholder="/"
                                                            className="font-mono text-xs"
                                                        />
                                                    </Field>
                                                </div>
                                            </>
                                        )}

                                        <Field>
                                            <FieldLabel htmlFor="app-desc">Description</FieldLabel>
                                            <Input
                                                id="app-desc"
                                                value={description}
                                                onChange={(e) => setDescription(e.target.value)}
                                                placeholder="Optional description"
                                            />
                                        </Field>

                                        <div className="bg-muted/50 flex items-center justify-between rounded-xl p-3">
                                            <div>
                                                <p className="text-foreground text-xs font-semibold">Auto-Deploy on Push</p>
                                                <p className="text-muted-foreground text-xs">
                                                    Automatically trigger a build when commits land on {branch || 'main'}
                                                </p>
                                            </div>
                                            <Switch checked={autoDeploy} onCheckedChange={setAutoDeploy} />
                                        </div>
                                    </FieldGroup>
                                </CardContent>
                            </Card>

                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base font-semibold">Build Configuration</CardTitle>
                                    <CardDescription>
                                        Choose how your source code is packaged into an OCI container image.
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <FieldGroup>
                                        <Field>
                                            <FieldLabel>Build Pack</FieldLabel>
                                            <Select
                                                value={buildType}
                                                onValueChange={(v) => v && setBuildType(v as BuildType)}
                                                disabled={sourceType === 'docker'}
                                            >
                                                <SelectTrigger>
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectGroup>
                                                        <SelectItem value="nixpacks">Nixpacks (Recommended)</SelectItem>
                                                        <SelectItem value="dockerfile">Dockerfile</SelectItem>
                                                        <SelectItem value="static">Static Site (Nginx)</SelectItem>
                                                        <SelectItem value="buildpacks">Heroku / Paketo Buildpacks</SelectItem>
                                                    </SelectGroup>
                                                </SelectContent>
                                            </Select>
                                        </Field>

                                        {buildType === 'dockerfile' ? (
                                            <Field>
                                                <FieldLabel htmlFor="app-dockerfile">Dockerfile Path</FieldLabel>
                                                <Input
                                                    id="app-dockerfile"
                                                    value={dockerfilePath}
                                                    onChange={(e) => setDockerfilePath(e.target.value)}
                                                    placeholder="Dockerfile"
                                                    className="font-mono text-xs"
                                                />
                                            </Field>
                                        ) : null}

                                        {buildType === 'static' ? (
                                            <Field>
                                                <FieldLabel htmlFor="app-pubdir">Publish Directory</FieldLabel>
                                                <Input
                                                    id="app-pubdir"
                                                    value={publishDirectory}
                                                    onChange={(e) => setPublishDirectory(e.target.value)}
                                                    placeholder="dist"
                                                    className="font-mono text-xs"
                                                />
                                            </Field>
                                        ) : null}

                                        <Field>
                                            <FieldLabel htmlFor="app-build-cmd">Custom Build Command</FieldLabel>
                                            <Input
                                                id="app-build-cmd"
                                                value={buildCommand}
                                                onChange={(e) => setBuildCommand(e.target.value)}
                                                placeholder="npm run build (leave blank for auto-detection)"
                                                className="font-mono text-xs"
                                            />
                                        </Field>

                                        <Field>
                                            <FieldLabel htmlFor="app-start-cmd">Custom Start Command</FieldLabel>
                                            <Input
                                                id="app-start-cmd"
                                                value={startCommand}
                                                onChange={(e) => setStartCommand(e.target.value)}
                                                placeholder="npm start (leave blank for auto-detection)"
                                                className="font-mono text-xs"
                                            />
                                            <FieldDescription>
                                                Container name: <code className="font-mono">{service.appName}</code>
                                            </FieldDescription>
                                        </Field>
                                    </FieldGroup>
                                </CardContent>
                                <CardFooter className="border-border justify-end border-t">
                                    <Button type="submit" disabled={updateMutation.isPending}>
                                        {updateMutation.isPending ? 'Saving...' : 'Save Configuration'}
                                    </Button>
                                </CardFooter>
                            </Card>
                        </div>
                    </form>
                </TabsContent>

                {/* Environment tab */}
                <TabsContent value="environment">
                    <EnvPanel
                        env={service.env}
                        inheritedEnv={projectEnv}
                        onSave={(env) => updateMutation.mutate({ env })}
                        isSaving={updateMutation.isPending}
                    />
                </TabsContent>

                {/* Domains tab */}
                <TabsContent value="domains">
                    <DomainsPanel serviceId={service.id} appName={service.appName} domains={service.domains} serverIp={serverIp} />
                </TabsContent>

                {/* Deployments tab */}
                <TabsContent value="deployments">
                    <DeploymentsPanel serviceId={service.id} onDeploy={onDeploy} isDeploying={isDeploying} />
                </TabsContent>

                {/* Logs tab */}
                <TabsContent value="logs">
                    <LogViewer
                        title={`Runtime Logs — ${service.appName}`}
                        lines={runtimeLogs}
                        isStreaming={service.status === 'running'}
                        emptyMessage={
                            service.status === 'running'
                                ? 'Waiting for container stdout/stderr...'
                                : 'Container is not running. Start or deploy the service to stream live logs.'
                        }
                    />
                </TabsContent>

                {/* Advanced tab */}
                <TabsContent value="advanced">
                    <div className="flex flex-col gap-4">
                        <form onSubmit={handleSaveAdvanced}>
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base font-semibold">Resources, Scaling & Ports</CardTitle>
                                    <CardDescription>
                                        Configure container CPU/Memory limits, horizontal replicas and host port bindings.
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="gap-6">
                                    <FieldGroup>
                                        <div className="grid gap-4 sm:grid-cols-4">
                                            <Field>
                                                <FieldLabel htmlFor="adv-cpu">CPU Limit (cores)</FieldLabel>
                                                <Input
                                                    id="adv-cpu"
                                                    type="number"
                                                    step="0.5"
                                                    value={cpuLimit}
                                                    onChange={(e) => setCpuLimit(e.target.value)}
                                                    placeholder="Unlimited"
                                                />
                                            </Field>
                                            <Field>
                                                <FieldLabel htmlFor="adv-mem">Memory Limit (MB)</FieldLabel>
                                                <Input
                                                    id="adv-mem"
                                                    type="number"
                                                    value={memoryLimit}
                                                    onChange={(e) => setMemoryLimit(e.target.value)}
                                                    placeholder="Unlimited"
                                                />
                                            </Field>
                                            <Field>
                                                <FieldLabel htmlFor="adv-replicas">Replicas</FieldLabel>
                                                <Input
                                                    id="adv-replicas"
                                                    type="number"
                                                    min={1}
                                                    max={16}
                                                    value={replicas}
                                                    onChange={(e) => setReplicas(e.target.value)}
                                                />
                                            </Field>
                                            <Field>
                                                <FieldLabel htmlFor="adv-health">Health Check Path</FieldLabel>
                                                <Input
                                                    id="adv-health"
                                                    value={healthCheckPath}
                                                    onChange={(e) => setHealthCheckPath(e.target.value)}
                                                    placeholder="/health"
                                                    className="font-mono text-xs"
                                                />
                                            </Field>
                                        </div>

                                        <div className="border-border flex flex-col gap-3 rounded-xl border p-4">
                                            <div>
                                                <p className="text-foreground text-xs font-semibold">Published Host Ports</p>
                                                <p className="text-muted-foreground text-xs">
                                                    Expose non-HTTP ports directly on the server host interface.
                                                </p>
                                            </div>
                                            {ports.map((p) => (
                                                <div key={p.id} className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-xs">
                                                    <span className="font-mono">
                                                        0.0.0.0:{p.published} → {p.target}/{p.protocol}
                                                    </span>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon-xs"
                                                        onClick={() => setPorts((prev) => prev.filter((x) => x.id !== p.id))}
                                                    >
                                                        <Trash />
                                                    </Button>
                                                </div>
                                            ))}
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Input
                                                    size="sm"
                                                    type="number"
                                                    value={newPubPort}
                                                    onChange={(e) => setNewPubPort(e.target.value)}
                                                    placeholder="Host port (e.g. 8080)"
                                                    className="w-40"
                                                />
                                                <Input
                                                    size="sm"
                                                    type="number"
                                                    value={newTargetPort}
                                                    onChange={(e) => setNewTargetPort(e.target.value)}
                                                    placeholder="Container port (e.g. 3000)"
                                                    className="w-48"
                                                />
                                                <Button type="button" variant="outline" size="sm" onClick={addPortMapping}>
                                                    <Plus data-icon="inline-start" />
                                                    Add Port
                                                </Button>
                                            </div>
                                        </div>
                                    </FieldGroup>
                                </CardContent>
                                <CardFooter className="border-border justify-end border-t">
                                    <Button type="submit" disabled={updateMutation.isPending}>
                                        {updateMutation.isPending ? 'Saving...' : 'Save Advanced Settings'}
                                    </Button>
                                </CardFooter>
                            </Card>
                        </form>

                        <Card className="border-destructive/30">
                            <CardHeader>
                                <div>
                                    <CardTitle className="text-destructive text-base font-semibold">Danger Zone</CardTitle>
                                    <CardDescription>
                                        Deleting this application stops all running containers, removes Traefik routes and purges build logs.
                                    </CardDescription>
                                </div>
                                <CardAction>
                                    <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
                                        <Trash data-icon="inline-start" />
                                        Delete Application
                                    </Button>
                                </CardAction>
                            </CardHeader>
                        </Card>
                    </div>
                </TabsContent>
            </Tabs>

            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {service.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This action cannot be undone. Container <code className="font-mono">{service.appName}</code> and all
                            associated deployments will be permanently deleted.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() => deleteMutation.mutate()}
                            disabled={deleteMutation.isPending}
                        >
                            {deleteMutation.isPending ? 'Deleting...' : 'Delete Application'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
