export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }

  if (Notification.permission === 'granted') {
    return 'granted';
  }

  try {
    const permission = await Notification.requestPermission();
    return permission;
  } catch (e) {
    console.error('Error requesting notification permission:', e);
    return 'denied';
  }
}

export function sendPushNotification(title: string, options?: NotificationOptions, vibrate = false): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }

  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    const defaultOptions: NotificationOptions = {
      icon: 'https://bin.bnbstatic.com/static/images/common/favicon.ico',
      badge: 'https://bin.bnbstatic.com/static/images/common/favicon.ico',
      requireInteraction: true,
      ...options,
    };

    // Try service worker notification first (better on mobile)
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then((registration) => {
        registration.showNotification(title, defaultOptions);
      }).catch(() => {
        new Notification(title, defaultOptions);
      });
    } else {
      const notif = new Notification(title, defaultOptions);
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
    }

    // Trigger mobile vibration if supported
    if (vibrate && 'vibrate' in navigator) {
      navigator.vibrate([300, 150, 300]);
    }

    return true;
  } catch (err) {
    console.error('Push notification dispatch error:', err);
    return false;
  }
}
