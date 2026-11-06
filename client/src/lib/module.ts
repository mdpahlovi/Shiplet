export const MODULES = {
    dashboard: {
        path: '/',
        title: 'Dashboard',
        description: 'Overview of platform activity, servers and deployments.',
    },
    projects: {
        path: '/projects',
        title: 'Projects',
        description: 'Group applications, databases and compose stacks.',
    },
    deployments: {
        path: '/deployments',
        title: 'Deployments',
        description: 'Real-time deployment history and build logs across all services.',
    },
    servers: {
        path: '/servers',
        title: 'Servers',
        description: 'Manage local and remote Docker nodes and monitor resources.',
    },
    templates: {
        path: '/templates',
        title: 'Templates',
        description: 'One-click open-source applications and stacks.',
    },
    settings: {
        path: '/settings',
        title: 'Settings',
        description: 'Manage your account, credentials, Git providers and backups.',
    },
} as const

export type ModuleKey = keyof typeof MODULES
export type ModuleConfig<TModule extends ModuleKey = ModuleKey> = (typeof MODULES)[TModule]
export type ModulePath<TModule extends ModuleKey = ModuleKey> = (typeof MODULES)[TModule]['path']

export const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[]

export const getModule = <TModule extends ModuleKey>(key: TModule): (typeof MODULES)[TModule] => MODULES[key]

export const getModuleByPath = (path: string): ModuleKey | undefined => MODULE_KEYS.find((key) => MODULES[key].path === path)
