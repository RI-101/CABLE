import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatCurrency, formatDate } from "@/lib/utils";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payments — ARKS" };

export default async function CallCenterPaymentsPage() {
  await requireRole(["callcenter", "boss"]);
  const supabase = createClient();

  const { data: payments } = await supabase
    .from("payments")
    .select(
      "id, customer_id, amount, payment_method, payment_reference, status, created_at, customers(full_name, stb_number)"
    )
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-5xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Payments</h1>
        <p className="text-sm text-text-muted mt-1">
          To record a payment, search a customer on Home and use the customer detail page.
        </p>
      </header>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Recent payments ({payments?.length ?? 0})</h2>
        </CardHeader>
        <CardBody className="p-0 overflow-x-auto">
          {!payments || payments.length === 0 ? (
            <div className="px-5 py-10 text-center text-text-muted text-sm">
              No payments recorded yet.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wider text-text-muted">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Date</th>
                  <th className="text-left px-5 py-3 font-medium">Customer</th>
                  <th className="text-left px-5 py-3 font-medium">STB</th>
                  <th className="text-left px-5 py-3 font-medium">Amount</th>
                  <th className="text-left px-5 py-3 font-medium">Method</th>
                  <th className="text-left px-5 py-3 font-medium">Ref</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payments.map((p) => {
                  const cust = (p as { customers?: { full_name?: string; stb_number?: string } })
                    .customers;
                  return (
                    <tr key={p.id} className="hover:bg-surface-2 transition">
                      <td className="px-5 py-3 text-text-muted">{formatDate(p.created_at)}</td>
                      <td className="px-5 py-3">
                        <Link href={`/customer/${p.customer_id}`} className="hover:text-accent">
                          {cust?.full_name}
                        </Link>
                      </td>
                      <td className="px-5 py-3 font-mono">{cust?.stb_number}</td>
                      <td className="px-5 py-3 font-mono">{formatCurrency(p.amount)}</td>
                      <td className="px-5 py-3 capitalize">{p.payment_method.replace("_", " ")}</td>
                      <td className="px-5 py-3 font-mono text-text-muted">
                        {p.payment_reference ?? "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
