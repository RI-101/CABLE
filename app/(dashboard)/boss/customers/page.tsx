import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CustomersHub } from "./CustomersHub";
import { ImportExcelDialog } from "./ImportExcelDialog";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customers — ARKS" };

export default async function BossCustomersPage() {
  const user = await requireRole(["boss"]);
  const supabase = createClient();

  const [{ data: networks }, { data: customers }] = await Promise.all([
    supabase.from("networks").select("id, name").order("name"),
    supabase
      .from("customers")
      .select(
        `id, network_id, full_name, phone, whatsapp, address, area,
         account_no, boc_number, stb_number, vc_number,
         current_plan, plan_expiry, service_started_at, installation_date,
         status, monthly_amount, secondary_tv_count,
         created_at,
         networks(name)`
      )
      .order("created_at", { ascending: false })
      .limit(2000)
  ]);

  type Row = {
    id: string;
    network_id: string;
    network_name: string;
    full_name: string;
    phone: string;
    address: string;
    area: string | null;
    account_no: string | null;
    boc_number: string | null;
    stb_number: string;
    vc_number: string | null;
    current_plan: string | null;
    plan_expiry: string | null;
    service_started_at: string | null;
    installation_date: string | null;
    status: string;
    monthly_amount: string | number | null;
  };

  const rows: Row[] = (customers ?? []).map((c) => ({
    ...c,
    network_name: (c as { networks?: { name?: string } }).networks?.name ?? ""
  })) as unknown as Row[];

  return (
    <div className="p-6 lg:p-8 space-y-5 max-w-[1600px]">
      <header className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Customers</h1>
          <p className="text-sm text-text-muted mt-1">
            {rows.length.toLocaleString("en-IN")} records · {user.role === "boss" ? "all networks" : ""}
          </p>
        </div>
        <ImportExcelDialog networks={networks ?? []} />
      </header>

      <CustomersHub rows={rows} networks={networks ?? []} />
    </div>
  );
}
