"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Badge, statusTone } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";

type Customer = {
  id: string;
  full_name: string;
  phone: string;
  stb_number: string;
  status: string;
  current_plan: string | null;
  plan_expiry: string | null;
  network_id: string;
};

export function CustomerSearchTable() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Customer[] | null>(null);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults(null);
      return;
    }
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/customers/search?q=${encodeURIComponent(term)}&limit=20`, {
          signal: ctrl.signal
        });
        const data = await res.json();
        if (res.ok) setResults(data.customers ?? []);
      } catch {
        /* aborted */
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  return (
    <div className="space-y-3">
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search across networks — name, phone, STB number, VC number…"
      />
      {results !== null ? (
        <div className="bg-bg border border-border rounded-md max-h-96 overflow-auto">
          {loading && results.length === 0 ? (
            <div className="px-4 py-6 text-sm text-text-muted text-center">Searching…</div>
          ) : results.length === 0 ? (
            <div className="px-4 py-6 text-sm text-text-muted text-center">
              No matches for &quot;{q}&quot;
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {results.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/customer/${c.id}`}
                    className="flex items-center justify-between px-4 py-2.5 hover:bg-surface-2 transition"
                  >
                    <div className="min-w-0">
                      <div className="text-sm truncate">{c.full_name}</div>
                      <div className="text-xs text-text-muted font-mono mt-0.5">
                        {c.phone} · STB {c.stb_number}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-xs text-text-muted">{formatDate(c.plan_expiry)}</div>
                      <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
