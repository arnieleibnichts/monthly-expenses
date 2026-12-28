import { useSyncExternalStore } from 'react'

export type Route = { screen: string; rest: string[]; params: URLSearchParams; href: string }

const subscribe = (listener: () => void) => {
  addEventListener('hashchange', listener)
  addEventListener('hashreplace', listener)
  return () => {
    removeEventListener('hashchange', listener)
    removeEventListener('hashreplace', listener)
  }
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?')
  const [screen = '', ...rest] = path.split('/')
  return { screen, rest, params: new URLSearchParams(query), href: hash }
}

export function go(hash: string): void {
  location.hash = hash
}

/** Changes the address without a new history entry, for typing in the search box. */
export function replace(hash: string): void {
  history.replaceState(null, '', hash)
  dispatchEvent(new Event('hashreplace'))
}
