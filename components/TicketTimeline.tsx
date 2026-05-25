import { formatDate } from "@/lib/utils";

type TimelineEvent = {
  at: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  details?: Record<string, unknown>;
};

const ACTION_LABELS: Record<string, string> = {
  raised: "Raised",
  auto_assigned: "Auto-assigned",
  status_open: "Reopened",
  status_assigned: "Assigned",
  status_in_progress: "Marked in progress",
  status_resolved: "Resolved",
  status_escalated: "Escalated",
  status_cancelled: "Cancelled",
  escalated_to_pack_manager: "Escalated to Pack Manager",
  resumed_after_special_resolved: "Resumed by Pack Manager",
  automation_queued: "Automation queued",
  auto_created_from_mismatch: "Created from amount mismatch",
  update: "Updated"
};

const ACTION_TONE: Record<string, string> = {
  raised: "bg-accent",
  auto_assigned: "bg-warning",
  status_assigned: "bg-warning",
  status_in_progress: "bg-warning",
  status_resolved: "bg-success",
  status_escalated: "bg-danger",
  status_cancelled: "bg-text-muted",
  escalated_to_pack_manager: "bg-danger",
  resumed_after_special_resolved: "bg-success",
  automation_queued: "bg-accent",
  auto_created_from_mismatch: "bg-danger",
  update: "bg-text-muted"
};

export function TicketTimeline({ events }: { events: TimelineEvent[] | null | undefined }) {
  const list = Array.isArray(events) ? events : [];
  if (list.length === 0) {
    return <p className="text-sm text-text-muted">No events yet.</p>;
  }
  return (
    <ol className="relative pl-6 space-y-3">
      <span className="absolute left-2 top-2 bottom-2 w-px bg-border" aria-hidden />
      {list.map((e, i) => (
        <li key={i} className="relative">
          <span
            className={`absolute left-[-19px] top-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-bg ${
              ACTION_TONE[e.action] || "bg-text-muted"
            }`}
            aria-hidden
          />
          <div className="text-sm">
            <span className="font-medium">{ACTION_LABELS[e.action] || e.action.replace(/_/g, " ")}</span>
            {e.actor_role ? (
              <span className="text-text-muted text-xs ml-2">by {e.actor_role}</span>
            ) : null}
          </div>
          <div className="text-xs text-text-muted font-mono">
            {new Date(e.at).toLocaleString("en-IN", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit"
            })}
          </div>
          {e.details && Object.keys(e.details).length > 0 ? (
            <div className="text-xs text-text-muted mt-1 font-mono break-all">
              {Object.entries(e.details)
                .filter(([, v]) => v != null && v !== "")
                .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`)
                .join(" · ")}
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
