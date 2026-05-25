"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavItems({ items }: { items: Array<{ href: string; label: string }> }) {
  const pathname = usePathname();

  return (
    <>
      {items.map((item) => {
        const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/")) || (item.href !== "/" && pathname === item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={[
              "px-3 py-2 rounded-md text-sm transition whitespace-nowrap",
              active
                ? "bg-surface-2 text-text font-medium"
                : "text-text-muted hover:text-text hover:bg-surface-2"
            ].join(" ")}
          >
            {item.label}
          </Link>
        );
      })}
    </>
  );
}
