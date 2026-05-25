import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, statusTone } from "@/components/ui/badge";
import { CallCentreClient } from "./CallCentreClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Call Centre — ARKS" };

export default async function CallCenterHomePage() {
  const user = await requireRole(["callcenter", "boss"]);
  const supabase = createClient();

  const { data: network } = user.network_id
    ? await supabase.from("networks").select("id, name").eq("id", user.network_id).maybeSingle()
    : { data: null };

  const { data: myTickets } = await supabase
    .from("tickets")
    .select("id, ticket_type, status, priority, customer_id, created_at, customers(full_name, stb_number)")
    .eq("raised_by", user.id)
    .order("created_at", { ascending: false })
    .limit(10);

  // Customers expiring in next 3 days — proactive renewal list
  const threeDaysOut = new Date(Date.now() + 3 * 86400000).toISOString().split("T")[0];
  const today = new Date().toISOString().split("T")[0];
  const { data: expiring } = user.network_id
    ? await supabase
        .from("customers")
        .select("id, full_name, phone, area, stb_number, current_plan, plan_expiry, monthly_amount, status, network_id")
        .eq("network_id", user.network_id)
        .in("status", ["active", "expired"])
        .lte("plan_expiry", threeDaysOut)
        .gte("plan_expiry", new Date(Date.now() - 2 * 86400000).toISOString().split("T")[0])
        .order("plan_expiry", { ascending: true })
        .limit(30)
    : { data: [] };

  const { data: plans } = await supabase
    .from("plans")
    .select("id, name, monthly_price, mrp_price, payterm_days, category, network_id")
    .eq("is_active", true)
    .eq("is_offering", true)
    .order("mrp_price", { ascending: true, nullsFirst: false });

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-6xl">
      <header>
        <div className="text-xs uppercase tracking-wider text-text-muted">
          {network?.name ?? "All networks"}
        </div>
        <h1 className="text-3xl font-bold tracking-tight mt-1">Call Centre</h1>
        <p className="text-sm text-text-muted mt-1">
          Search a customer to raise a complaint or activation ticket.
        </p>
      </header>

      <CallCentreClient
        plans={(plans ?? []) as Parameters<typeof CallCentreClient>[0]["plans"]}
        networkId={user.network_id}
        currentUserId={user.id}
        expiringCustomers={(expiring ?? []) as Parameters<typeof CallCentreClient>[0]["expiringCustomers"]}
      />

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Recent tickets you raised</h2>
        </CardHeader>
        <CardBody className="p-0">
          {!myTickets || myTickets.length === 0 ? (
            <div className="px-5 py-8 text-center text-text-muted text-sm">
              No tickets yet — search a customer above to start.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {myTickets.map((t) => {
                const cust = (t as { customers?: { full_name?: string; stb_number?: string } }).customers;
                return (
                  <li key={t.id} className="px-5 py-3 flex items-center justify-between text-sm">
                    <div>
                      <div className="capitalize">
                        {t.ticket_type} · {cust?.full_name}
                      </div>
                      <div className="text-xs text-text-muted font-mono mt-0.5">
                        STB {cust?.stb_number} · {new Date(t.created_at).toLocaleString("en-IN")}
                      </div>
                    </div>
                    <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
