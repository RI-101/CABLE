import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser, ROLE_LABELS } from "@/lib/auth";
import { logoutAction } from "@/app/(auth)/login/actions";
import { NotificationBell } from "@/components/NotificationBell";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NavItems } from "@/components/NavItems";

const NAV: Record<string, Array<{ href: string; label: string }>> = {
  boss: [
    { href: "/boss",               label: "Overview"      },
    { href: "/boss/customers",     label: "Customers"     },
    { href: "/boss/tickets",       label: "Tickets"       },
    { href: "/boss/transactions",  label: "Transactions"  },
    { href: "/boss/packs",         label: "Packs"         },
    { href: "/boss/pack-management", label: "Pack Mgmt"  },
    { href: "/boss/employees",     label: "Employees"     },
    { href: "/boss/reports",       label: "Reports"       },
    { href: "/boss/settings",      label: "Settings"      }
  ],
  callcenter: [
    { href: "/callcenter",              label: "Home"        },
    { href: "/callcenter/customers",    label: "Customers"   },
    { href: "/callcenter/tickets",      label: "All Tickets" },
    { href: "/callcenter/my-tickets",   label: "My Tickets"  },
    { href: "/callcenter/payments",     label: "Payments"    },
    { href: "/callcenter/complaints",   label: "Complaints"  }
  ],
  pack_manager: [
    { href: "/packmanager",              label: "Home"        },
    { href: "/packmanager/tickets",      label: "All Tickets" },
    { href: "/packmanager/my-tickets",   label: "My Tickets"  }
  ],
  field: [
    { href: "/onfield",              label: "Home"        },
    { href: "/onfield/tickets",      label: "All Tickets" },
    { href: "/onfield/my-tickets",   label: "My Tickets"  },
    { href: "/onfield/customers",    label: "Customers"   }
  ]
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const nav = NAV[user.role] ?? [];

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-56 lg:min-h-dvh lg:flex lg:flex-col border-b lg:border-b-0 lg:border-r border-border bg-surface flex-shrink-0">
        {/* Brand */}
        <div className="px-5 py-5 border-b border-border flex items-center justify-between">
          <div>
            <div className="font-mono text-[10px] tracking-widest uppercase text-text-muted mb-0.5">ARKS</div>
            <div className="font-semibold text-sm tracking-tight leading-tight">
              {ROLE_LABELS[user.role]}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <NotificationBell />
          </div>
        </div>

        {/* Nav */}
        <nav className="px-2 py-3 flex lg:flex-col gap-0.5 overflow-x-auto lg:overflow-x-visible">
          <NavItems items={nav} />
        </nav>

        {/* Footer — desktop only */}
        <div className="mt-auto px-3 py-4 border-t border-border hidden lg:block">
          <div className="px-2 py-1 text-xs space-y-0.5 mb-2">
            <div className="font-medium truncate">{user.full_name}</div>
            <div className="font-mono text-text-muted truncate text-[11px]">{user.email}</div>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="w-full text-left px-2 py-1.5 text-xs text-text-muted hover:text-danger transition rounded-md"
            >
              Sign out
            </button>
          </form>
        </div>
      </aside>

      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
