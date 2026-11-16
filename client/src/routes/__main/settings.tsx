import { PageHeader } from '@/components/layout/page-header'
import {
    DestinationsSettings,
    GitProvidersSettings,
    NotificationsSettings,
    RegistriesSettings,
    SshKeysSettings,
    SystemSettings,
} from '@/components/settings/platform-settings'
import { ProfileForm } from '@/components/settings/profile-form'
import { SecurityForm } from '@/components/settings/security-form'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { z } from 'zod'

const VALID_TABS = ['profile', 'security', 'git', 'registries', 'ssh', 'destinations', 'notifications'] as const

type SettingsTab = (typeof VALID_TABS)[number]

const settingsSearchSchema = z.object({
    tab: z.enum(VALID_TABS).optional().catch(undefined),
    connected: z.string().optional().catch(undefined),
    error: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/__main/settings')({
    validateSearch: settingsSearchSchema,
    component: RouteComponent,
})

const TABS: { value: SettingsTab; label: string }[] = [
    { value: 'profile', label: 'My Profile' },
    { value: 'security', label: 'Security' },
    { value: 'git', label: 'Git Providers' },
    { value: 'registries', label: 'Registries' },
    { value: 'ssh', label: 'SSH Keys' },
    { value: 'destinations', label: 'S3 Backups' },
    { value: 'notifications', label: 'Notifications' },
]

function RouteComponent() {
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const tab: SettingsTab = search.tab ?? 'profile'

    useEffect(() => {
        if (!search.connected && !search.error) return

        if (search.connected) {
            const label = search.connected === 'github' ? 'GitHub App' : search.connected === 'gitlab' ? 'GitLab' : search.connected
            toast.add({
                type: 'success',
                title: `${label} connected`,
                description: 'Repository access and webhooks have been configured.',
            })
        } else if (search.error) {
            toast.add({
                type: 'error',
                title: 'Provider connection failed',
                description: search.error,
            })
        }

        void navigate({
            search: { tab: search.tab ?? 'git' },
            replace: true,
        })
    }, [search.connected, search.error, search.tab, navigate])

    function setTab(nextTab: SettingsTab) {
        void navigate({
            search: nextTab === 'profile' ? {} : { tab: nextTab },
            replace: true,
        })
    }

    return (
        <div className="flex flex-col gap-4">
            <PageHeader title="Settings" subtitle="Manage your account, Git providers, registries and alert channels." />

            <div className="bg-card flex max-w-max flex-wrap items-center gap-1 rounded-2xl p-1">
                {TABS.map((item) => (
                    <button
                        key={item.value}
                        type="button"
                        onClick={() => setTab(item.value)}
                        className={cn(
                            'flex h-8 items-center rounded-full px-4 text-sm font-medium transition-colors',
                            tab === item.value
                                ? 'bg-primary text-primary-foreground shadow-xs'
                                : 'text-muted-foreground hover:text-foreground',
                        )}
                    >
                        {item.label}
                    </button>
                ))}
            </div>

            {tab === 'profile' ? <ProfileForm /> : null}
            {tab === 'security' ? <SecurityForm /> : null}
            {tab === 'git' ? <GitProvidersSettings /> : null}
            {tab === 'registries' ? <RegistriesSettings /> : null}
            {tab === 'ssh' ? <SshKeysSettings /> : null}
            {tab === 'destinations' ? <DestinationsSettings /> : null}
            {tab === 'notifications' ? <NotificationsSettings /> : null}

            <SystemSettings />
        </div>
    )
}
