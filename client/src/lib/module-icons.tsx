import type { IconComponent } from 'reicon-react'
import { Folder2, Grid2, Rocket2, Server, Setting2, Widget5 } from 'reicon-react'
import type { ModuleKey } from './module'

/**
 * Keyed by `ModuleKey` so the type system flags a missing icon the moment
 * a module is added.
 */
export const MODULE_ICONS: Record<ModuleKey, IconComponent> = {
    dashboard: Widget5,
    projects: Folder2,
    deployments: Rocket2,
    servers: Server,
    templates: Grid2,
    settings: Setting2,
}
