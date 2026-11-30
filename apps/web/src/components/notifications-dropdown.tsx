'use client';

import { Bell, CheckCheck, Inbox } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatDateTime } from '@/lib/format';
import type { Notification } from '@/lib/types';
import { cn } from '@/lib/utils';

interface Props {
  unread: number;
  items: (Notification & { href: string })[];
  openAction: (formData: FormData) => Promise<void>;
  markAllAction: () => Promise<void>;
}

export function NotificationsDropdown({ unread, items, openAction, markAllAction }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={`Notifications, ${unread} unread`}
        >
          <Bell className="size-4" />
          {unread > 0 ? (
            <Badge className="absolute -top-1 -right-1 h-5 min-w-5 justify-center rounded-full px-1 text-xs">
              {unread > 99 ? '99+' : unread}
            </Badge>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <div className="flex items-center justify-between gap-2 pr-1">
          <DropdownMenuLabel>Notifications</DropdownMenuLabel>
          {unread > 0 ? (
            <form action={markAllAction}>
              <Button type="submit" variant="ghost" size="sm">
                <CheckCheck data-icon="inline-start" />
                Mark all read
              </Button>
            </form>
          ) : null}
        </div>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-6 text-center text-sm text-muted-foreground">
            <Inbox className="size-6" />
            No notifications yet. New enquiries, transfers and reminders appear here.
          </div>
        ) : (
          <ul className="max-h-96 overflow-y-auto">
            {items.map((item) => (
              <li key={item.id}>
                <form action={openAction}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="href" value={item.href} />
                  <button
                    type="submit"
                    className={cn(
                      'flex w-full flex-col gap-0.5 rounded-md px-2 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none',
                      !item.readAt && 'bg-accent/40',
                    )}
                  >
                    <span className={cn('leading-snug', !item.readAt && 'font-medium')}>{item.title}</span>
                    {item.body ? <span className="text-muted-foreground">{item.body}</span> : null}
                    <span className="text-xs text-muted-foreground">{formatDateTime(item.createdAt)}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
