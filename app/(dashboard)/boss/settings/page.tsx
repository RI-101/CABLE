import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isEncrypted } from "@/lib/encryption";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CredsForm } from "./CredsForm";
import { AutomationToggle } from "./AutomationToggle";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings — ARKS" };

export default async function BossSettingsPage() {
  await requireRole(["boss"]);
  const supabase = createClient();

  const { data: networks } = await supabase
    .from("networks")
    .select(
      "id, name, hathway_account_id, hathway_username_encrypted, hathway_password_encrypted, is_active, automation_enabled"
    )
    .order("name");

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-4xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-text-muted mt-1">
          Per-network credentials and automation controls.
          Passwords are AES-256-GCM encrypted — only the Python worker decrypts them at job time.
        </p>
      </header>

      <div className="space-y-4">
        {(networks ?? []).map((n) => {
          const hasCreds =
            isEncrypted(n.hathway_username_encrypted) &&
            isEncrypted(n.hathway_password_encrypted);
          const automationOn = n.automation_enabled !== false; // default true if null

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
                  <div className="flex items-center gap-2">
                    <Badge tone={automationOn ? "success" : "warning"}>
                      {automationOn ? "agent on" : "agent off"}
                    </Badge>
                    <Badge tone={hasCreds ? "success" : "warning"}>
                      {hasCreds ? "credentials set" : "needs credentials"}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardBody className="space-y-4">
                {/* Automation toggle */}
                <div className="border border-border rounded-md px-4 py-1">
                  <AutomationToggle networkId={n.id} enabled={automationOn} />
                </div>

                {!automationOn && (
                  <div className="text-xs text-warning bg-warning/10 border border-warning/30 rounded-md px-3 py-2">
                    Agent is OFF for this network. Activation tickets will be routed to the Pack Manager
                    for manual processing instead of the automation queue.
                  </div>
                )}

                {/* Hathway credentials */}
                <div>
                  <div className="text-xs text-text-muted mb-2">Hathway portal credentials</div>
                  <CredsForm networkId={n.id} hasCreds={hasCreds} />
                </div>
              </CardBody>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
