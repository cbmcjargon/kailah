// Payment notifications. There is deliberately no push server — the wallet
// has no backend watching addresses — so notifications fire while the wallet
// is open (App.tsx polls balances). Installed-PWA notifications go through
// the service worker registration so they render natively on Android.

const PREF_KEY = 'kailah.notify'

export function notifyPrefEnabled(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === '1'
  } catch {
    return false
  }
}

export function setNotifyPref(on: boolean): void {
  try {
    if (on) localStorage.setItem(PREF_KEY, '1')
    else localStorage.removeItem(PREF_KEY)
  } catch {
    // storage blocked — preference just won't persist
  }
}

export function notificationPermission(): NotificationPermission {
  return typeof Notification === 'undefined' ? 'denied' : Notification.permission
}

/**
 * False where the browser has no notifications at all: an iPhone or iPad
 * Safari tab, where only the wallet added to the Home Screen gets them.
 * notificationPermission() reads such a browser as 'denied'.
 */
export function notificationsSupported(): boolean {
  return typeof Notification !== 'undefined'
}

/**
 * What Settings says under System notifications while they are on but the
 * device won't show them, by cause (audit 2026-12-16, r2journeys-7): it
 * called every case "blocked for this site" and sent an iPhone's Safari tab
 * to a browser setting it doesn't have. Null once they are allowed.
 */
export function notificationNote(permission: NotificationPermission): string | null {
  if (!notificationsSupported()) {
    return 'This browser can’t show notifications here. On iPhone or iPad, add the wallet to your Home Screen first.'
  }
  if (permission === 'granted') return null
  if (permission === 'default') {
    return 'Not allowed yet. Turn this off and on again to be asked, or allow notifications for this site in your browser’s settings.'
  }
  return 'System notifications are blocked for this site, so alerts will only appear inside the app. Allow notifications in your browser settings to get them on your lock screen.'
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof Notification === 'undefined') return 'denied'
  try {
    return await Notification.requestPermission()
  } catch {
    return 'denied'
  }
}

export async function showSystemNotification(title: string, body: string): Promise<void> {
  if (notificationPermission() !== 'granted') return
  try {
    const reg =
      'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
    if (reg !== undefined) {
      await reg.showNotification(title, {
        body,
        icon: '/icon-192.png',
        // Android draws the badge from its alpha channel alone: the app
        // icon, an opaque square, came out as a white square in the status
        // bar (audit 2026-12-16, r2surfaces-5). The K on transparency.
        badge: '/badge-96.png',
      })
    } else if (typeof Notification !== 'undefined') {
      new Notification(title, { body, icon: '/icon-192.png' })
    }
  } catch {
    // best effort — the in-app toast is the guaranteed path
  }
}
