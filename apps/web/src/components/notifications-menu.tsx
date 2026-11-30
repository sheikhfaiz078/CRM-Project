import { refresh, revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import type { Notification, Page } from '@/lib/types';
import { NotificationsDropdown } from './notifications-dropdown';

function hrefFor(notification: Notification): string {
  if (notification.entityType === 'lead' && notification.entityId) return `/leads/${notification.entityId}`;
  if (notification.entityType === 'follow_up') return '/follow-ups';
  if (notification.entityType === 'whatsapp_conversation' && notification.entityId)
    return `/whatsapp?c=${notification.entityId}`;
  return '/';
}

async function openNotification(formData: FormData) {
  'use server';
  const id = String(formData.get('id') ?? '');
  const href = String(formData.get('href') ?? '/');
  await api(`/notifications/${id}/read`, { method: 'POST' }).catch(() => undefined);
  // The bell lives in the shared layout, which a redirect would otherwise reuse with the old count.
  revalidatePath('/', 'layout');
  redirect(href.startsWith('/') ? href : '/');
}

async function markAllRead() {
  'use server';
  await api('/notifications/read-all', { method: 'POST' });
  refresh();
}

/** Bell menu with the latest notifications for the signed-in user. */
export async function NotificationsMenu() {
  const [list, unread] = await Promise.all([
    api<Page<Notification>>('/notifications', { query: { pageSize: 8 } }),
    api<{ count: number }>('/notifications/unread-count'),
  ]);
  return (
    <NotificationsDropdown
      unread={unread.count}
      items={list.data.map((n) => ({ ...n, href: hrefFor(n) }))}
      openAction={openNotification}
      markAllAction={markAllRead}
    />
  );
}
