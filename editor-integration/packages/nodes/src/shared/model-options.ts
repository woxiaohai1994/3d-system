'use client'

import type { ItemNode } from '@pascal-app/core'
import { type ComponentType, createContext } from 'react'

export type WindowLayout = { columns: number; top: number; split: boolean }

// Hosts can supply their own catalogue without making the node package depend on the app.
export const ModelOptions = createContext<{
  ItemStyles?: ComponentType<{ node: ItemNode }>
  windowLayouts: WindowLayout[]
}>({ windowLayouts: [] })
