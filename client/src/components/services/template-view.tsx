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
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, Service } from '@/lib/api'
import { servicesApi } from '@/lib/api'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Trash } from 'reicon-react'
import { DomainsPanel } from './domains-panel/template'
import { EnvPanel } from './env-panel'
import { InstancePanel } from './instance-panel'
import { ServiceLogs } from './logs/service-logs'

export function TemplateView({
    service,
    onDeleted,
    tab,
    onTabChange,
}: {
    service: Service
    onDeleted: () => void
    tab: string | null
    onTabChange: (tab: string) => void
}) {
    const [deleteOpen, setDeleteOpen] = useState(false)

    const deleteMutation = useMutation({
        mutationFn: () => servicesApi.remove(service.id),
        onSuccess: (response) => {
            setDeleteOpen(false)
            toast.add({ type: 'info', title: 'Template deleted', description: response.data.message })
            onDeleted()
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete template', description: error.message })
        },
    })

    return (
        <>
            <Tabs value={tab} onValueChange={onTabChange}>
                <TabsList>
                    <TabsTrigger value="general">General</TabsTrigger>
                    <TabsTrigger value="environment">Environment</TabsTrigger>
                    <TabsTrigger value="domains">Domains</TabsTrigger>
                    <TabsTrigger value="instance">Instance</TabsTrigger>
                    <TabsTrigger value="logs">Logs</TabsTrigger>
                    <TabsTrigger value="advanced">Advanced</TabsTrigger>
                </TabsList>

                <TabsContent value="general"></TabsContent>

                <TabsContent value="environment">
                    <EnvPanel serviceId={service.id} canManage={service.canManage} />
                </TabsContent>

                <TabsContent value="domains">
                    <DomainsPanel serviceId={service.id} canManage={service.canManage} />
                </TabsContent>

                <TabsContent value="instance">
                    <InstancePanel service={service} />
                </TabsContent>

                <TabsContent value="logs">
                    <ServiceLogs service={service} />
                </TabsContent>

                <TabsContent value="advanced">
                    {service.canManage ? (
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-destructive">Danger Zone</CardTitle>
                                <CardDescription>
                                    Deleting this template permanently destroys its workloads, domains and environment variables.
                                </CardDescription>
                                <CardAction>
                                    <Button variant="destructive" size="sm" className="my-1" onClick={() => setDeleteOpen(true)}>
                                        <Trash data-icon="inline-start" />
                                        Delete Template
                                    </Button>
                                </CardAction>
                            </CardHeader>
                        </Card>
                    ) : null}
                </TabsContent>
            </Tabs>

            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {service.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            All workloads, domains, and persistent volumes for <code className="font-mono">{service.releaseName}</code> will
                            be permanently deleted.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() => deleteMutation.mutate()}
                            disabled={deleteMutation.isPending}
                        >
                            {deleteMutation.isPending ? 'Deleting...' : 'Delete Template'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
