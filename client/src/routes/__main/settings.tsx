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
import { cn } from '@/lib/utils'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

export const Route = createFileRoute('/__main/settings')({
    component: RouteComponent,
})

type SettingsTab = 'profile' | 'security' | 'git' | 'ssh' | 'registries' | 'destinations' | 'notifications'

const TABS: { value: SettingsTab; label: string }[] = [
    { value: 'profile', label: 'My Profile' },
    { value: 'security', label: 'Security' },
    { value: 'git', label: 'Git Providers' },
    { value: 'ssh', label: 'SSH Keys' },
    { value: 'registries', label: 'Registries' },
    { value: 'destinations', label: 'S3 Backups' },
    { value: 'notifications', label: 'Notifications' },
]

function RouteComponent() {
    const [tab, setTab] = useState<SettingsTab>('profile')

    return (
        <div className="flex flex-col gap-4">
            <PageHeader title="Settings" subtitle="Manage your account, Git providers, SSH keys, registries and S3 backup buckets." />

            <div className="bg-card flex w-max flex-wrap items-center gap-1 rounded-full p-1">
                {TABS.map((item) => (
                    <button
                        key={item.value}
                        type="button"
                        onClick={() => setTab(item.value)}
                        className={cn(
                            'flex h-8 items-center rounded-full px-4 text-sm font-semibold transition-colors',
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
            {tab === 'ssh' ? <SshKeysSettings /> : null}
            {tab === 'registries' ? <RegistriesSettings /> : null}
            {tab === 'destinations' ? <DestinationsSettings /> : null}
            {tab === 'notifications' ? <NotificationsSettings /> : null}

            <SystemSettings />
        </div>
    )
}
