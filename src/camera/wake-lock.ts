/** Keep the screen on while the camera is in use. Best effort. */
export async function keepScreenOn(): Promise<void> {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') await navigator.wakeLock.request('screen');
  } catch {
    /* not critical */
  }
}
