export const MODULES = {
    dashboard: {
        path: '/',
        title: 'Dashboard',
        description: 'Overview of your projects, workloads, servers and deployments.',
    },
    projects: {
        path: '/projects',
        title: 'Projects',
        description: 'Organize your applications and managed databases.',
    },
    servers: {
        path: '/servers',
        title: 'Servers',
        description: 'Manage local and remote nodes and monitor resources.',
    },
    terminal: {
        path: '/terminal',
        title: 'Terminal',
        description: 'Open an interactive shell inside Shiplet or service pods.',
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
