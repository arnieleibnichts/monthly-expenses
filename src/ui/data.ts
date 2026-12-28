import { liveQuery } from 'dexie'
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { db } from '../data/db'
import { resolveCategory } from '../domain/categories/categorise'
import { completeMonths } from '../domain/month/coverage'
import type { MonthData } from '../domain/month/month'
import { UNCATEGORISED } from '../domain/month/month'
import type { Account, Category, Import } from '../domain/types'

export type AppData = MonthData & {
  imports: Import[]
  accounts: Account[]
  spread: boolean
  /** Categories in use, without merged ones. */
  active: Category[]
  resolve: (id: string) => string
  name: (id: string) => string
}

export function useAppData(onError: (error: unknown) => void): AppData | undefined {
  const [raw, setRaw] = useState<Omit<AppData, 'complete' | 'active' | 'resolve' | 'name'>>()
  useEffect(() => {
    const subscription = liveQuery(async () => {
      const [transactions, categories, imports, accounts, spread] = await Promise.all([
        db.transactions.toArray(), db.categories.toArray(), db.imports.toArray(), db.accounts.toArray(),
        db.settings.get('spreadYearly'),
      ])
      return { transactions, categories, imports, accounts, spread: spread?.value === true }
    }).subscribe({ next: setRaw, error: onError })
    return () => subscription.unsubscribe()
  }, [onError])
  return useMemo(() => {
    if (!raw) return undefined
    const resolve = (id: string) => resolveCategory(id, raw.categories)?.id ?? UNCATEGORISED
    return {
      ...raw,
      complete: completeMonths(raw.imports),
      active: raw.categories.filter((c) => !c.mergedInto).sort((a, b) => a.name.localeCompare(b.name)),
      resolve,
      name: (id: string) => resolveCategory(id, raw.categories)?.name ?? 'Uncategorised',
    }
  }, [raw])
}

export type AppActions = {
  /** Shows a short message that screen readers also hear. */
  announce: (text: string) => void
  /** Blocks the app update while an import is being saved. */
  setSaving: (saving: boolean) => void
}

export const DataContext = createContext<(AppData & AppActions) | null>(null)

export function useData() {
  const data = useContext(DataContext)
  if (!data) throw new Error('No data yet')
  return data
}
