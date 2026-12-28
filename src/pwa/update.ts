/**
 * 'ready': a new version waits until the user presses Update.
 * 'reload': another tab already switched to the new version, so this one should be reloaded.
 */
export type UpdateState = 'none' | 'ready' | 'reload'

let registration: ServiceWorkerRegistration | undefined
let accepted = false

export async function startUpdates(onChange: (state: UpdateState) => void): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const container = navigator.serviceWorker
  const hadController = Boolean(container.controller)
  container.addEventListener('controllerchange', () => {
    // The page reloads only after the user pressed Update in this tab.
    if (accepted) location.reload()
    else if (hadController) onChange('reload')
  })
  const base = import.meta.env.BASE_URL
  registration = await container.register(`${base}sw.js`, { scope: base })
  const check = () => {
    if (registration?.waiting && container.controller) onChange('ready')
  }
  check()
  registration.addEventListener('updatefound', () => {
    registration?.installing?.addEventListener('statechange', check)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration?.update().catch(() => undefined)
  })
}

export function applyUpdate(): void {
  if (!registration?.waiting) return location.reload()
  accepted = true
  registration.waiting.postMessage({ type: 'SKIP_WAITING' })
}
