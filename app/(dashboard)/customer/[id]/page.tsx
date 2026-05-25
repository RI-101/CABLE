import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Badge, statusTone } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CustomerActions } from "@/components/customer/CustomerActions";
import { formatCurrency, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Returns days until expiry (negative = already expired). */
function daysUntilExpiry(d: string | null): number | null {
  if (!d) return null;
  const ms = new Date(d).getTime() - Date.now();
  return Math.ceil(ms / 86_400_000);
}

/** Human-readable "N days left / EXPIRED N days ago" label. */
function expiryLabel(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return "expires today";
  if (days === 1) return "expires tomorrow";
  if (days > 0) return `${days} days left`;
  if (days === -1) return "expired yesterday";
  return `expired ${Math.abs(days)} days ago`;
}

function expiryColor(days: number | null): string {
  if (days === null) return "";
  if (days < 0) return "text-danger";
  if (days <= 3) return "text-danger";
  if (days <= 7) return "text-warning";
  return "text-success";
}

export default async function CustomerDetailPage({
  params
}: {
  params: { id: string };
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const supabase = createClient();
  const { data: customer } = await supabase
    .from("customers")
    .select("*, networks(name, hathway_account_id)")
    .eq("id", params.id)
    .maybeSingle();

  if (!customer) notFound();

  const [
    { data: payments },
    { data: complaints },
    { data: jobs }
  ] = await Promise.all([
    supabase
      .from("payments")
      .select("id, amount, payment_method, payment_reference, status, created_at")
      .eq("customer_id", params.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("complaints")
      .select("id, type, status, priority, description, created_at, resolved_at")
      .eq("customer_id", params.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("automation_jobs")
      .select(
        "id, job_type, status, attempts, created_at, completed_at, error_message, proof_screenshot_url"
      )
      .eq("customer_id", params.id)
      .order("created_at", { ascending: false })
      .limit(20)
  ]);

  const days = daysUntilExpiry(customer.plan_expiry);
  const label = expiryLabel(days);
  const exColor = expiryColor(days);

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-5xl">
      <div className="text-xs text-text-muted">
        <Link
          href={user.role === "boss" ? "/boss/customers" : "/callcenter"}
          className="hover:text-text"
        >
          ← back
        </Link>
      </div>

      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-text-muted">
            {customer.networks?.name}
          </div>
          <h1 className="text-3xl font-bold tracking-tight mt-1">
            {customer.full_name}
          </h1>
          <div className="text-sm text-text-muted font-mono mt-1">
            STB · {customer.stb_number}
          </div>
        </div>
        <div className="flex items-center gap-2 self-start flex-wrap">
          <Badge tone={statusTone(customer.status)}>{customer.status}</Badge>
        </div>
      </header>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <h2 className="font-medium text-sm">Customer info</h2>
            </CardHeader>
            <CardBody className="grid sm:grid-cols-2 gap-y-3 gap-x-6 text-sm">
              <KV k="Phone" v={customer.phone} mono />
              <KV k="WhatsApp" v={customer.whatsapp ?? "—"} mono />
              <KV k="STB number" v={customer.stb_number} mono />
              <KV k="VC number" v={customer.vc_number ?? "—"} mono />
              <KV k="Account no." v={customer.account_no ?? "—"} mono />
              <KV k="Pack" v={customer.current_plan ?? "—"} />
              <KV k="Monthly amount" v={formatCurrency(customer.monthly_amount)} />

              {/* Plan expiry with days-to-expire */}
              <div>
                <div className="text-xs text-text-muted">Plan expiry</div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span>{formatDate(customer.plan_expiry)}</span>
                  {label ? (
                    <span className={`text-xs font-medium ${exColor}`}>
                      {label}
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Service started */}
              <div>
                <div className="text-xs text-text-muted">Service started</div>
                <div className="mt-0.5">
                  {formatDate(customer.service_started_at)}
                  {customer.service_started_at && customer.plan_expiry ? (
                    <span className="text-xs text-text-muted ml-2">
                      {(() => {
                        const planDays = Math.ceil(
                          (new Date(customer.plan_expiry).getTime() -
                            new Date(customer.service_started_at).getTime()) /
                            86_400_000
                        );
                        return planDays > 0 ? `(${planDays}-day plan)` : "";
                      })()}
                    </span>
                  ) : null}
                </div>
              </div>

              <KV k="Last recharge" v={formatDate(customer.last_recharge_date)} />
              <KV k="Last amount" v={formatCurrency(customer.last_recharge_amount)} />

              <div className="sm:col-span-2">
                <div className="text-xs text-text-muted">Address</div>
                <div className="mt-1">
                  {customer.address}
                  {customer.area ? ` · ${customer.area}` : ""}
                </div>
              </div>
              {customer.notes ? (
                <div className="sm:col-span-2">
                  <div className="text-xs text-text-muted">Notes</div>
                  <div className="mt-1 whitespace-pre-wrap">{customer.notes}</div>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="font-medium text-sm">Actions</h2>
            </CardHeader>
            <CardBody>
              <CustomerActions
                customerId={customer.id}
                status={customer.status}
                role={user.role}
              />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <HistoryCard
            title="Recent payments"
            empty="No payments yet"
            items={(payments ?? []).map((p) => ({
              key: p.id,
              left: formatCurrency(p.amount),
              right: p.payment_method,
              sub: formatDate(p.created_at)
            }))}
          />
          <HistoryCard
            title="Complaints"
            empty="No complaints"
            items={(complaints ?? []).map((c) => ({
              key: c.id,
              left: c.type.replace(/_/g, " "),
              right: c.status,
              sub: formatDate(c.created_at)
            }))}
          />
          <HistoryCard
            title="Automation jobs"
            empty="No jobs"
            items={(jobs ?? []).map((j) => ({
              key: j.id,
              left: j.job_type,
              right: j.status,
              sub: formatDate(j.created_at)
            }))}
          />

        </div>
      </div>
    </div>
  );
}

function KV({
  k,
  v,
  mono
}: {
  k: string;
  v: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div>
      <div className="text-xs text-text-muted">{k}</div>
      <div className={`mt-0.5 ${mono ? "font-mono" : ""}`}>{v}</div>
    </div>
  );
}

function HistoryCard({
  title,
  empty,
  items
}: {
  title: string;
  empty: string;
  items: Array<{ key: string; left: string; right: string; sub: string }>;
}) {
  return (
    <Card>
      <CardHeader>
        <h3 className="font-medium text-sm">{title}</h3>
      </CardHeader>
      <CardBody className="p-0">
        {items.length === 0 ? (
          <div className="px-5 py-6 text-xs text-text-muted text-center">
            {empty}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((i) => (
              <li
                key={i.key}
                className="px-5 py-3 flex items-baseline justify-between text-sm"
              >
                <div>
                  <div className="capitalize">{i.left}</div>
                  <div className="text-xs text-text-muted mt-0.5">{i.sub}</div>
                </div>
                <Badge tone={statusTone(i.right)}>{i.right}</Badge>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
