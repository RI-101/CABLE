"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";

type Notification = {
  id: string;
  notification_type: string;
  title: string;
  body: string | null;
  href: string | null;
  read_at: string | null;
  created_at: string;
};

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  async function load() {
    try {
      const r = await fetch("/api/notifications/unread");
      if (!r.ok) return;
      const d = await r.json();
      setItems(d.notifications ?? []);
      setUnread(d.unread_count ?? 0);
    } catch {}
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  async function markAllRead() {
    await fetch("/api/notifications/unread", { method: "POST" });
    setUnread(0);
    setItems((xs) => xs.map((x) => ({ ...x, read_at: new Date().toISOString() })));
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative p-2 rounded-md hover:bg-surface-2 transition"
        aria-label="Notifications"
      >
        <Bell className="w-4 h-4 text-text-muted" />
        {unread > 0 ? (
          <span className="absolute top-1 right-1 w-2 h-2 bg-danger rounded-full" />
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 mt-1 w-80 bg-surface border border-border rounded-lg shadow-xl z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 border-b border-border">
            <div className="text-sm font-medium">Notifications</div>
            {unread > 0 ? (
              <button onClick={markAllRead} className="text-xs text-accent hover:underline">
                Mark all read
              </button>
            ) : null}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-6 text-sm text-text-muted text-center">No notifications</div>
            ) : (
              items.map((n) => (
                <Link
                  key={n.id}
                  href={n.href || "#"}
                  className={`block px-4 py-2 border-b border-border last:border-b-0 hover:bg-surface-2 transition ${
                    !n.read_at ? "bg-surface-2/50" : ""
                  }`}
                  onClick={() => setOpen(false)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-medium truncate">{n.title}</div>
                    {!n.read_at ? <span className="w-1.5 h-1.5 bg-accent rounded-full shrink-0 mt-1.5" /> : null}
                  </div>
                  {n.body ? <div className="text-xs text-text-muted mt-0.5 line-clamp-2">{n.body}</div> : null}
                  <div className="text-xs text-text-muted font-mono mt-1">
                    {new Date(n.created_at).toLocaleString("en-IN", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit"
                    })}
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
