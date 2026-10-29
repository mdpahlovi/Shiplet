import type { IconComponent } from 'reicon-react'
import { Setting2, Widget5 } from 'reicon-react'
import type { ModuleKey } from './module'

/**
 * Keyed by `ModuleKey` so the type system flags a missing icon the moment
 * a module is added.
 */
export const MODULE_ICONS: Record<ModuleKey, IconComponent> = {
    dashboard: Widget5,
    settings: Setting2,
}
