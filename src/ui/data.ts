import { liveQuery } from 'dexie'
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { db } from '../data/db'
import { resolveCategory } from '../domain/categories/categorise'
import { completeMonths } from '../domain/month/coverage'
import type { MonthData } from '../domain/month/month'
import { UNCATEGORISED } from '../domain/month/month'
import { findSavings, type Savings } from '../domain/savings'
import { readThresholds, type Thresholds } from '../domain/savings/thresholds'
import type { Account, Category, Decision, Import, MerchantRule } from '../domain/types'

export type AppData = MonthData & {
  imports: Import[]
  accounts: Account[]
  spread: boolean
  rules: MerchantRule[]
  decisions: Decision[]
  thresholds: Thresholds
  /** When the last backup file was made. */
  lastBackup: string | null
  /** True when an import is newer than the last backup. */
  backupDue: boolean
  /** Categories in use, without merged ones. */
  active: Category[]
  resolve: (id: string) => string
  name: (id: string) => string
}

export function useAppData(onError: (error: unknown) => void): AppData | undefined {
  const [raw, setRaw] = useState<Omit<AppData, 'complete' | 'backupDue' | 'active' | 'resolve' | 'name'>>()
  useEffect(() => {
    const subscription = liveQuery(async () => {
      const [transactions, categories, imports, accounts, rules, decisions, spread, thresholds, lastBackup] = await Promise.all([
        db.transactions.toArray(), db.categories.toArray(), db.imports.toArray(), db.accounts.toArray(),
        db.merchantRules.toArray(), db.decisions.toArray(),
        db.settings.get('spreadYearly'), db.settings.get('thresholds'), db.settings.get('lastBackup'),
      ])
      return {
        transactions, categories, imports, accounts, rules, decisions, spread: spread?.value === true,
        thresholds: readThresholds(thresholds?.value), lastBackup: typeof lastBackup?.value === 'string' ? lastBackup.value : null,
      }
    }).subscribe({ next: setRaw, error: onError })
    return () => subscription.unsubscribe()
  }, [onError])
  return useMemo(() => {
    if (!raw) return undefined
    const resolve = (id: string) => resolveCategory(id, raw.categories)?.id ?? UNCATEGORISED
    return {
      ...raw,
      complete: completeMonths(raw.imports),
      backupDue: raw.imports.some((i) => i.importedAt > (raw.lastBackup ?? '')),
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
  /** Removes all data and stored files. The app then shows only the result. */
  deleteAll: () => Promise<void>
}

export const DataContext = createContext<(AppData & AppActions) | null>(null)

export function useData() {
  const data = useContext(DataContext)
  if (!data) throw new Error('No data yet')
  return data
}

export function useSavings(): Savings {
  const { transactions, categories, complete, imports, thresholds } = useData()
  return useMemo(() => findSavings({ transactions, categories, complete, imports }, thresholds), [transactions, categories, complete, imports, thresholds])
}
