// Minimal Service Worker for PWA installation support
const CACHE_NAME = 'ai-chat-v1';

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
    // 对 API 请求不做缓存，直接透传
    if (event.request.url.includes('/api/')) {
        return;
    }
    // 对其他资源使用网络优先策略
    event.respondWith(
        fetch(event.request).catch(() => {
            return caches.match(event.request);
        })
    );
});
