export const MODULES = {
    dashboard: {
        path: '/',
        title: 'Dashboard',
        description: 'Overview of platform activity and key metrics.',
    },
    settings: {
        path: '/settings',
        title: 'Settings',
        description: 'Manage your account & apps',
    },
} as const

export type ModuleKey = keyof typeof MODULES
export type ModuleConfig<TModule extends ModuleKey = ModuleKey> = (typeof MODULES)[TModule]
export type ModulePath<TModule extends ModuleKey = ModuleKey> = (typeof MODULES)[TModule]['path']

export const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[]

export const getModule = <TModule extends ModuleKey>(key: TModule): (typeof MODULES)[TModule] => MODULES[key]

export const getModuleByPath = (path: string): ModuleKey | undefined => MODULE_KEYS.find((key) => MODULES[key].path === path)
