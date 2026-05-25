"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Select, Input } from "@/components/ui/input";

type PreviewResult = {
  headers: string[];
  rows: Array<Record<string, unknown>>;
  total_rows: number;
  suggested_mapping: Record<string, string | null>;
};

const TARGET_FIELDS: Array<[string, string]> = [
  ["full_name", "Full name"],
  ["phone", "Phone"],
  ["whatsapp", "WhatsApp"],
  ["address", "Address"],
  ["area", "Area"],
  ["stb_number", "STB number"],
  ["vc_number", "VC number"],
  ["account_no", "Account no"],
  ["boc_number", "BOC"],
  ["current_plan", "Pack name"],
  ["plan_expiry", "Pack end date"],
  ["service_started_at", "Pack start date"],
  ["installation_date", "Installation date"],
  ["monthly_amount", "Pack price"],
  ["status", "Status"]
];

export function ImportExcelDialog({
  networks
}: {
  networks: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [networkId, setNetworkId] = useState(networks[0]?.id ?? "");
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [step, setStep] = useState<"upload" | "review" | "done">("upload");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{
    inserted: number;
    updated: number;
    skipped: number;
    network: string;
    errors?: Array<{ row: number; reason: string }>;
  } | null>(null);

  async function uploadPreview() {
    if (!file || !networkId) return;
    setBusy(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("network_id", networkId);
      const r = await fetch("/api/customers/import/preview", { method: "POST", body: fd });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Preview failed");
      setPreview(data);
      setMapping(Object.fromEntries(
        Object.entries(data.suggested_mapping || {}).filter(([, v]) => v) as Array<[string, string]>
      ));
      setStep("review");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview || !networkId) return;
    setBusy(true);
    setErr(null);
    try {
      // Use ALL parsed rows from the preview's first sheet — we don't have
      // the full set in the preview response, so re-upload here to commit.
      // Simpler approach: re-upload to a commit endpoint that re-parses.
      // For now, ship the same preview rows we have (boss should re-upload
      // for large sheets — but our preview returns first 10 only).
      // → Read the full file via a fresh FormData upload to commit.
      const fd = new FormData();
      fd.append("file", file!);
      fd.append("network_id", networkId);
      // Re-parse on server then commit using mapping
      const previewRes = await fetch("/api/customers/import/preview", { method: "POST", body: fd });
      const previewAll = await previewRes.json();
      if (!previewRes.ok) throw new Error(previewAll.error || "Could not parse file");

      // The preview endpoint returns first 10 — for full ingest we need
      // every row. Use sheet_to_json on the client too.
      const XLSX = await import("xlsx");
      const buf = await file!.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]!]!;
      const rows = XLSX.utils.sheet_to_json(ws, { defval: "" }) as Array<Record<string, unknown>>;

      const r = await fetch("/api/customers/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ network_id: networkId, rows, column_map: mapping })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Commit failed");
      setResult(data);
      setStep("done");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setOpen(false);
    setFile(null);
    setPreview(null);
    setMapping({});
    setStep("upload");
    setResult(null);
    setErr(null);
  }

  if (!open) {
    return <Button onClick={() => setOpen(true)}>Import Excel</Button>;
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-surface border border-border rounded-lg w-full max-w-4xl my-8">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <h2 className="font-medium">Import customers from Excel</h2>
          <button onClick={reset} className="text-text-muted hover:text-text">✕</button>
        </div>

        {step === "upload" ? (
          <div className="p-5 space-y-4">
            <div>
              <label className="text-xs text-text-muted block mb-1">Network</label>
              <Select value={networkId} onChange={(e) => setNetworkId(e.target.value)}>
                {networks.map((n) => (
                  <option key={n.id} value={n.id}>{n.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="text-xs text-text-muted block mb-1">Excel file (.xls / .xlsx)</label>
              <Input
                type="file"
                accept=".xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            {err ? (
              <div className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-md px-3 py-2">
                {err}
              </div>
            ) : null}
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={reset}>Cancel</Button>
              <Button onClick={uploadPreview} disabled={!file || !networkId || busy}>
                {busy ? "Parsing…" : "Preview"}
              </Button>
            </div>
          </div>
        ) : null}

        {step === "review" && preview ? (
          <div className="p-5 space-y-4">
            <div className="text-sm">
              Found <span className="font-mono">{preview.total_rows}</span> rows ·{" "}
              <span className="text-text-muted">{preview.headers.length} columns</span>.
              Verify the column mapping below, then commit.
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {TARGET_FIELDS.map(([key, label]) => (
                <div key={key}>
                  <label className="text-xs text-text-muted block mb-1">{label}</label>
                  <Select
                    value={mapping[key] ?? ""}
                    onChange={(e) =>
                      setMapping((m) => ({ ...m, [key]: e.target.value }))
                    }
                  >
                    <option value="">— skip —</option>
                    {preview.headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>

            <div className="border border-border rounded-md overflow-hidden">
              <div className="px-4 py-2 text-xs text-text-muted bg-surface-2">
                Preview · first {preview.rows.length} rows
              </div>
              <div className="overflow-auto max-h-72">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2 sticky top-0">
                    <tr>
                      {preview.headers.slice(0, 12).map((h) => (
                        <th key={h} className="text-left px-3 py-2 font-medium whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {preview.rows.map((row, i) => (
                      <tr key={i}>
                        {preview.headers.slice(0, 12).map((h) => (
                          <td key={h} className="px-3 py-1.5 font-mono whitespace-nowrap">
                            {String(row[h] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {err ? (
              <div className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-md px-3 py-2">
                {err}
              </div>
            ) : null}

            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={() => setStep("upload")}>Back</Button>
              <Button onClick={commit} disabled={busy || !mapping.stb_number}>
                {busy ? "Importing…" : `Import ${preview.total_rows} rows`}
              </Button>
            </div>
          </div>
        ) : null}

        {step === "done" && result ? (
          <div className="p-5 space-y-4">
            <div className="text-success font-medium">Import complete · {result.network}</div>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Inserted" value={result.inserted} tone="success" />
              <Stat label="Updated" value={result.updated} tone="accent" />
              <Stat label="Skipped" value={result.skipped} tone={result.skipped > 0 ? "warning" : "default"} />
            </div>
            {result.errors && result.errors.length > 0 ? (
              <div>
                <div className="text-xs text-text-muted mb-1">First errors:</div>
                <ul className="text-xs font-mono space-y-1">
                  {result.errors.slice(0, 10).map((e, i) => (
                    <li key={i} className="text-danger">row {e.row}: {e.reason}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="flex justify-end">
              <Button onClick={reset}>Done</Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone
}: {
  label: string;
  value: number;
  tone: "success" | "accent" | "warning" | "default";
}) {
  const accent =
    tone === "success" ? "text-success" :
    tone === "accent" ? "text-accent" :
    tone === "warning" ? "text-warning" : "text-text";
  return (
    <div className="bg-bg border border-border rounded-md p-3 text-center">
      <div className={`text-2xl font-semibold font-mono ${accent}`}>{value}</div>
      <div className="text-xs text-text-muted mt-1">{label}</div>
    </div>
  );
}
