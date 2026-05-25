type DayBar = { date: string; label: string; count: number };

function computeStreak(resolvedDays: Set<string>): number {
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().slice(0, 10);

  // Allow streak to continue if today hasn't had activity yet
  const start = resolvedDays.has(todayStr)
    ? today
    : resolvedDays.has(yesterdayStr)
    ? yesterday
    : null;

  if (!start) return 0;

  let streak = 0;
  const cur = new Date(start);
  while (resolvedDays.has(cur.toISOString().slice(0, 10))) {
    streak++;
    cur.setDate(cur.getDate() - 1);
  }
  return streak;
}

export function MyTicketsGamification({
  tickets,
  role,
}: {
  tickets: { created_at: string; resolved_at: string | null }[];
  role: "callcenter" | "field" | "pack_manager";
}) {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const weekAgo = new Date(now);
  weekAgo.setDate(weekAgo.getDate() - 6);

  const resolvedTickets = tickets.filter((t) => t.resolved_at);
  const resolvedDays = new Set(resolvedTickets.map((t) => new Date(t.resolved_at!).toISOString().slice(0, 10)));

  const streak = computeStreak(resolvedDays);

  // Today / week counts — for CC use created_at (tickets raised), for field/pm use resolved_at
  const activityField = role === "callcenter" ? "created_at" : "resolved_at";
  const todayCount = tickets.filter((t) => {
    const val = t[activityField];
    return val && new Date(val).toISOString().slice(0, 10) === todayStr;
  }).length;
  const weekCount = tickets.filter((t) => {
    const val = t[activityField];
    return val && new Date(val) >= weekAgo;
  }).length;
  const totalResolved = resolvedTickets.length;

  // Last 14 days chart
  const days: DayBar[] = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (13 - i));
    const dateStr = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    const count = tickets.filter((t) => {
      const val = t[activityField];
      return val && new Date(val).toISOString().slice(0, 10) === dateStr;
    }).length;
    return { date: dateStr, label, count };
  });

  const maxCount = Math.max(...days.map((d) => d.count), 1);

  const streakColor =
    streak >= 7 ? "text-success bg-success/10 border-success/30"
    : streak >= 3 ? "text-warning bg-warning/10 border-warning/30"
    : streak > 0  ? "text-text bg-surface-2 border-border"
    : "text-text-muted bg-surface border-border";

  const actionLabel = role === "callcenter" ? "raised" : "resolved";

  return (
    <div className="bg-surface border border-border rounded-xl p-5 space-y-5">
      {/* Stats row */}
      <div className="grid grid-cols-3 gap-3">
        <StatBox label="Today" value={todayCount} action={actionLabel} />
        <StatBox label="This week" value={weekCount} action={actionLabel} />
        <StatBox label="Total resolved" value={totalResolved} />
      </div>

      {/* Streak + chart row */}
      <div className="flex items-end gap-5">
        {/* Streak badge */}
        <div className={`shrink-0 border rounded-lg px-4 py-3 text-center min-w-[90px] ${streakColor}`}>
          <div className="text-2xl font-bold tracking-tight leading-none">{streak}</div>
          <div className="text-[10px] uppercase tracking-wider mt-1 font-medium opacity-80">
            day streak
          </div>
        </div>

        {/* Day chart */}
        <div className="flex-1 min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-text-muted mb-2">
            Activity — last 14 days
          </div>
          <div className="flex items-end gap-0.5 h-12">
            {days.map((d) => {
              const pct = d.count === 0 ? 0 : Math.max((d.count / maxCount) * 100, 8);
              const isToday = d.date === todayStr;
              return (
                <div
                  key={d.date}
                  title={`${d.label}: ${d.count} ${actionLabel}`}
                  className="flex-1 flex flex-col justify-end"
                >
                  <div
                    style={{ height: `${pct}%` }}
                    className={`rounded-t transition-all ${
                      d.count === 0
                        ? "bg-border"
                        : isToday
                        ? "bg-accent"
                        : "bg-accent/50"
                    }`}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex justify-between text-[9px] text-text-muted mt-1 px-0.5">
            <span>{days[0].label}</span>
            <span>Today</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatBox({ label, value, action }: { label: string; value: number; action?: string }) {
  return (
    <div className="bg-surface-2 rounded-lg px-4 py-3">
      <div className="text-[10px] uppercase tracking-wider text-text-muted font-medium">{label}</div>
      <div className="stat-hero-sm mt-1">{value}</div>
      {action && (
        <div className="text-[10px] text-text-muted mt-0.5">{action}</div>
      )}
    </div>
  );
}
