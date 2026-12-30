// Background Web Push Event Listener for CNW Workforce PWA
// Imported automatically by Workbox-generated sw.js

self.addEventListener('push', (event) => {
  let payload = {
    title: 'CNW Workforce Management',
    body: 'You have a new workforce notification.',
    tag: 'cnw-push',
    url: '/',
  };

  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        tag: parsed.tag || payload.tag,
        url: parsed.url || '/',
      };
    }
  } catch (e) {
    try {
      if (event.data) {
        payload.body = event.data.text() || payload.body;
      }
    } catch (_) {
      // keep default payload
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/notification-icon.png',
      badge: '/notification-badge.png',
      tag: payload.tag,
      renotify: true,
      vibrate: [150, 80, 150],
      data: { url: payload.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
