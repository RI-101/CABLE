import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Field — ARKS" };

export default async function FieldHomePage() {
  const user = await requireRole(["field", "boss"]);
  const supabase = createClient();

  const { data: tasks } = await supabase
    .from("complaints")
    .select("id, type, priority, status, created_at, customer_id")
    .eq("assigned_to", user.id)
    .in("status", ["assigned", "in_progress"])
    .order("created_at", { ascending: false })
    .limit(20);

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-2xl mx-auto">
      <header>
        <div className="text-xs uppercase tracking-wider text-text-muted">Field</div>
        <h1 className="text-xl font-semibold tracking-tight mt-1">
          {user.full_name.split(" ")[0]}&apos;s tasks
        </h1>
      </header>

      {!tasks || tasks.length === 0 ? (
        <div className="bg-surface border border-border rounded-lg p-8 text-center">
          <div className="text-3xl mb-2">·</div>
          <p className="text-text-muted text-sm">
            No tasks assigned. Enjoy the quiet — or check back later.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {tasks.map((t) => (
            <li
              key={t.id}
              className="bg-surface border border-border rounded-lg p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-medium capitalize">{t.type.replace(/_/g, " ")}</div>
                  <div className="text-xs text-text-muted font-mono mt-1">
                    {new Date(t.created_at).toLocaleString("en-IN")}
                  </div>
                </div>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full border ${
                    t.priority === "urgent"
                      ? "border-danger/40 text-danger"
                      : t.priority === "high"
                        ? "border-warning/40 text-warning"
                        : "border-border text-text-muted"
                  }`}
                >
                  {t.priority}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
