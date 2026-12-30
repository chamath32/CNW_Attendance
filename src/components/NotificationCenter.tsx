import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellRing, CheckCircle2, AlertTriangle, Info, X, Check } from 'lucide-react';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: 'success' | 'warning' | 'info';
  timestamp: string; // ISO
  read?: boolean;
}

export function formatSLDateTimeShort(iso: string): { dateStr: string; timeStr: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { dateStr: '', timeStr: '' };
  const sl = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const dd = sl.getUTCDate().toString().padStart(2, '0');
  const mm = (sl.getUTCMonth() + 1).toString().padStart(2, '0');
  const yy = sl.getUTCFullYear().toString().slice(-2);
  const hh = sl.getUTCHours().toString().padStart(2, '0');
  const mi = sl.getUTCMinutes().toString().padStart(2, '0');
  return { dateStr: `${dd}/${mm}/${yy}`, timeStr: `${hh}:${mi}` };
}

/**
 * Send a native OS / Android / Samsung notification panel alert via the PWA Service Worker.
 * Android Chrome & installed PWAs require ServiceWorkerRegistration.showNotification().
 */
export async function sendDeviceNotification(
  title: string,
  message: string,
  tag?: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: message,
    icon: '/notification-icon.png',
    badge: '/notification-badge.png',
    tag: tag || `cnw-${Date.now()}`,
    renotify: true,
    vibrate: [150, 80, 150],
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // Fallback to window Notification below
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

interface ToastStackProps {
  toasts: AppNotification[];
  onDismiss: (id: string) => void;
}

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return createPortal(
    <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-[9998] flex flex-col gap-2.5 pointer-events-none">
      {toasts.map((t) => {
        const styles =
          t.type === 'success'
            ? 'bg-emerald-950/95 border-emerald-400/40 text-white'
            : t.type === 'warning'
            ? 'bg-amber-950/95 border-amber-400/50 text-white'
            : 'bg-[#02353C]/95 border-[#3FD0C9]/40 text-white';

        const icon =
          t.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : t.type === 'warning' ? (
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-5 h-5 text-[#3FD0C9] shrink-0 mt-0.5" />
          );

        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto rounded-2xl border shadow-2xl px-4 py-3.5 backdrop-blur-md flex items-start gap-3 transition-all ${styles}`}
          >
            {icon}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-extrabold tracking-wide leading-tight">{t.title}</p>
              <p className="text-xs text-white/90 mt-1 leading-snug">{t.message}</p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body
  );
};

export interface PushSubscriberInfo {
  userId: string;
  employeeId?: string;
  role: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Subscribe this device to real-time background Web Push (VAPID) via Cloudflare Worker.
 */
export async function subscribeToWebPush(subscriber: PushSubscriberInfo): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return false;
  }

  try {
    const keyRes = await fetch('/api/push/public-key');
    if (!keyRes.ok) return false;
    const { publicKey } = (await keyRes.json()) as { publicKey?: string };
    if (!publicKey) return false;

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      });
    }

    const subJson = sub.toJSON();
    const p256dh = subJson.keys?.p256dh;
    const auth = subJson.keys?.auth;
    if (!sub.endpoint || !p256dh || !auth) return false;

    const saveRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: subscriber.userId,
        employeeId: subscriber.employeeId || null,
        role: subscriber.role,
        endpoint: sub.endpoint,
        p256dh,
        auth,
      }),
    });
    return saveRes.ok;
  } catch {
    return false;
  }
}

interface NotificationBellProps {
  notifications: AppNotification[];
  unreadCount: number;
  onMarkAllRead: () => void;
  buttonClassName?: string;
  pushSubscriber?: PushSubscriberInfo;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
  notifications,
  unreadCount,
  onMarkAllRead,
  buttonClassName = 'p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition-colors',
  pushSubscriber,
}) => {
  const [open, setOpen] = useState(false);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; right: number; isMobile: boolean }>({
    top: 64,
    right: 16,
    isMobile: false,
  });
  const [permState, setPermState] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const updatePosition = () => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const isMobile = window.innerWidth < 640;
    const rightGap = Math.max(12, window.innerWidth - rect.right);
    const topPos = Math.min(rect.bottom + 8, window.innerHeight - 120);
    setDropdownPos({ top: topPos, right: rightGap, isMobile });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        buttonRef.current &&
        !buttonRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleReposition = () => updatePosition();
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  // Automatically sync/register background Web Push subscription when permission is already granted
  useEffect(() => {
    if (permState === 'granted' && pushSubscriber) {
      void subscribeToWebPush(pushSubscriber);
    }
  }, [permState, pushSubscriber?.userId, pushSubscriber?.employeeId, pushSubscriber?.role]);

  const handleEnablePhoneAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermState(result);
      if (result === 'granted') {
        if (pushSubscriber) {
          await subscribeToWebPush(pushSubscriber);
        }
        await sendDeviceNotification(
          'CNW Workforce Alerts Enabled',
          'You will now receive real-time Petty Cash, Salary Advance & Attendance alerts even when the app is closed.',
          'cnw-perm-enabled'
        );
      }
    } catch {
      // ignore permission errors
    }
  };

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          updatePosition();
          setOpen((prev) => {
            const next = !prev;
            if (next && unreadCount > 0) {
              onMarkAllRead();
            }
            return next;
          });
        }}
        title="Activity Notifications"
        aria-label="Activity Notifications"
        className={`relative ${buttonClassName}`}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shadow ring-2 ring-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            style={
              dropdownPos.isMobile
                ? { top: `${dropdownPos.top}px`, left: '12px', right: '12px' }
                : { top: `${dropdownPos.top}px`, right: `${dropdownPos.right}px` }
            }
            className={`fixed ${
              dropdownPos.isMobile ? 'mx-auto max-w-sm' : 'w-96'
            } max-h-[75vh] bg-white text-slate-800 rounded-2xl shadow-2xl border border-slate-200 z-[9999] flex flex-col overflow-hidden`}
          >
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#006D77]" />
                <span className="text-xs font-extrabold text-[#02353C]">
                  Notifications ({notifications.length})
                </span>
              </div>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="text-[11px] font-bold text-[#006D77] hover:text-[#004B57] inline-flex items-center gap-1"
                  >
                    <Check className="w-3 h-3" />
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close notifications"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Mobile / Phone Notification Panel Permission Bar */}
            {permState === 'default' && (
              <div className="px-4 py-2.5 bg-teal-50 border-b border-teal-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BellRing className="w-4 h-4 text-[#006D77] shrink-0" />
                  <p className="text-[11px] font-semibold text-[#02353C] leading-tight">
                    Send alerts to your phone notification bar
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleEnablePhoneAlerts}
                  className="px-2.5 py-1.5 rounded-lg bg-[#006D77] hover:bg-[#004B57] text-white text-[10px] font-extrabold shrink-0 transition-colors"
                >
                  Enable
                </button>
              </div>
            )}
            {permState === 'granted' && (
              <div className="px-4 py-1.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
                <span className="text-[10px] font-bold text-emerald-800 inline-flex items-center gap-1">
                  <BellRing className="w-3 h-3 text-emerald-600" />
                  Phone Notification Panel: ON
                </span>
              </div>
            )}
            {permState === 'denied' && (
              <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-[10px] text-rose-800">
                Phone notifications are blocked in browser settings. Enable notifications for this site in Chrome → Site settings → Notifications.
              </div>
            )}

            <div className="overflow-y-auto divide-y divide-slate-100 max-h-80">
              {notifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No recent notifications yet.
                </div>
              ) : (
                notifications.slice(0, 20).map((n) => {
                  const { dateStr, timeStr } = formatSLDateTimeShort(n.timestamp);
                  return (
                    <div
                      key={n.id}
                      className={`px-4 py-3 text-left transition-colors ${
                        n.read ? 'bg-white' : 'bg-amber-50/60'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {n.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : n.type === 'warning' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        ) : (
                          <Info className="w-4 h-4 text-[#006D77] shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-slate-800 truncate">{n.title}</p>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {dateStr} {timeStr}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">{n.message}</p>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
