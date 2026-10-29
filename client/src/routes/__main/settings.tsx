import { PageHeader } from '@/components/layout/page-header'
import { ProfileForm } from '@/components/settings/profile-form'
import { SecurityForm } from '@/components/settings/security-form'
import { cn } from '@/lib/utils'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

export const Route = createFileRoute('/__main/settings')({
    component: RouteComponent,
})

type SettingsTab = 'profile' | 'security'

const TABS: { value: SettingsTab; label: string }[] = [
    { value: 'profile', label: 'My Profile' },
    { value: 'security', label: 'Security' },
]

function RouteComponent() {
    const [tab, setTab] = useState<SettingsTab>('profile')

    return (
        <>
            <PageHeader title="Settings" subtitle="Manage your account & apps" />

            <div className="bg-muted flex w-max rounded-full p-1">
                {TABS.map((item) => (
                    <button
                        key={item.value}
                        type="button"
                        onClick={() => setTab(item.value)}
                        className={cn(
                            'flex h-9 items-center rounded-full px-6 text-sm font-semibold transition-colors',
                            tab === item.value ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground',
                        )}
                    >
                        {item.label}
                    </button>
                ))}
            </div>

            {tab === 'profile' ? <ProfileForm /> : <SecurityForm />}
        </>
    )
}
