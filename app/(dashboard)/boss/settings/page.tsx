import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isEncrypted } from "@/lib/encryption";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CredsForm } from "./CredsForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings — ARKS" };

export default async function BossSettingsPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  const { data: networks } = await supabase
    .from("networks")
    .select(
      "id, name, hathway_account_id, hathway_username_encrypted, hathway_password_encrypted, is_active"
    )
    .order("name");

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-4xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-text-muted mt-1">
          Hathway portal credentials per network. Passwords are encrypted before storage
          (AES-256-GCM); only the Python automation worker decrypts them at job time.
        </p>
      </header>

      <div className="space-y-4">
        {(networks ?? []).map((n) => {
          const hasCreds =
            isEncrypted(n.hathway_username_encrypted) &&
            isEncrypted(n.hathway_password_encrypted);
          return (
            <Card key={n.id}>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium">{n.name}</div>
                    <div className="text-xs text-text-muted font-mono mt-0.5">
                      Account · {n.hathway_account_id}
                    </div>
                  </div>
                  <Badge tone={hasCreds ? "success" : "warning"}>
                    {hasCreds ? "credentials set" : "needs credentials"}
                  </Badge>
                </div>
              </CardHeader>
              <CardBody>
                <CredsForm networkId={n.id} hasCreds={hasCreds} />
              </CardBody>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
