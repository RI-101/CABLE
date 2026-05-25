"""
Customer Master Summary Report — XLSX download + upsert.

Path through the Hathway portal:
  Reports → Customer Master Summary → click "Generate Excel"
  → catch download → parse with openpyxl → upsert into public.customers
  (keyed on network_id + stb_number).

Runs as job_type='customer_master_sync'.
"""

from __future__ import annotations

import asyncio
import re
import tempfile
import os
from datetime import datetime, timezone
from typing import Any, TYPE_CHECKING

if TYPE_CHECKING:
    from hathway_agent import HathwayAgent

from utils.logger import get_logger
from utils.screenshot import capture
from utils.supabase_client import get_client

_log = get_logger()

# Relative to the Transaction/ base (e.g. ../Reports/ resolves correctly from Home.aspx)
REPORT_RELATIVE = "../Reports/rptCustomerMasterSummaryReport.aspx"
GENERATE_EXCEL_BTN = "#MasterBody_btnGenerateExcel"

# Content-type fragments that indicate an Excel/TSV file response
_FILE_CT_FRAGMENTS = (
    "ms-excel",
    "spreadsheetml",
    "tab-separated",
    "text/csv",
    "application/excel",
    "application/x-excel",
)


# ---------------------------------------------------------------------------
# Download helpers
# ---------------------------------------------------------------------------

async def _click_and_capture_file(
    page, btn_sel: str, log_tag: str, timeout_s: int = 180
) -> tuple[bytes, str]:
    """
    Click *btn_sel* and return (file_bytes, content_type).

    Uses two concurrent mechanisms so we catch the download regardless of
    whether the Hathway server sets Content-Disposition: attachment or not:

      1. Playwright's native 'download' event  (fires for attachment header)
      2. Response-body interception             (fires for any Excel content-type)

    Raises asyncio.TimeoutError if neither fires within *timeout_s* seconds.
    """
    body_future: asyncio.Future[tuple[bytes, str]] = asyncio.get_event_loop().create_future()

    async def on_response(response) -> None:
        if body_future.done():
            return
        ct = response.headers.get("content-type", "").lower()
        disp = response.headers.get("content-disposition", "").lower()
        is_file = (
            any(frag in ct for frag in _FILE_CT_FRAGMENTS)
            or ("attachment" in disp and "html" not in ct)
        )
        if not is_file:
            return
        try:
            body = await response.body()
            if len(body) > 200 and not body_future.done():
                _log.info(f"{log_tag} response interceptor: ct={ct!r} size={len(body)}")
                body_future.set_result((body, ct))
        except Exception as exc:
            _log.debug(f"{log_tag} response body read error: {exc}")

    page.on("response", on_response)

    # Playwright download event — fires when Content-Disposition: attachment
    dl_task = asyncio.ensure_future(
        page.wait_for_event("download", timeout=timeout_s * 1000)
    )

    try:
        await page.click(btn_sel, force=True, timeout=5_000)

        done, pending = await asyncio.wait(
            {dl_task, asyncio.ensure_future(body_future)},
            timeout=timeout_s,
            return_when=asyncio.FIRST_COMPLETED,
        )

        for t in pending:
            t.cancel()

        if not done:
            raise asyncio.TimeoutError(
                f"No file download in {timeout_s}s — "
                "check that the report button is not blocked by a modal"
            )

        winner = next(iter(done))
        result = winner.result()  # raises if the task itself raised

        if isinstance(result, tuple):
            # Response interceptor won
            data, ct = result
            _log.info(f"{log_tag} captured via response interceptor ({len(data)} bytes)")
            return data, ct
        else:
            # Playwright Download object won
            path = await result.path()
            with open(str(path), "rb") as f:
                data = f.read()
            _log.info(f"{log_tag} captured via Playwright download event ({len(data)} bytes)")
            return data, "application/vnd.ms-excel"

    finally:
        page.remove_listener("response", on_response)
        if not dl_task.done():
            dl_task.cancel()


# ---------------------------------------------------------------------------
# Parsing helpers
# ---------------------------------------------------------------------------

def _parse_num(v: Any) -> float | None:
    if v is None or v == "":
        return None
    try:
        return float(re.sub(r"[^\d.\-]", "", str(v)))
    except Exception:
        return None


def _parse_date(v: Any) -> str | None:
    """Parse various Excel date formats → ISO yyyy-mm-dd."""
    if v is None or v == "":
        return None
    if isinstance(v, datetime):
        return v.date().isoformat()
    s = str(v).strip().lstrip("'")  # strip Excel text-prefix apostrophe
    if not s:
        return None
    # dd/mm/yyyy or dd-mm-yyyy
    m = re.match(r"^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})", s)
    if m:
        d, mo, y = m.groups()
        return f"{y}-{int(mo):02d}-{int(d):02d}"
    # yyyy-mm-dd already
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        y, mo, d = m.groups()
        return f"{y}-{int(mo):02d}-{int(d):02d}"
    # dd-MMM-yyyy
    m = re.match(r"^(\d{1,2})[\-\s]([A-Za-z]{3})[\-\s](\d{4})$", s)
    if m:
        d, mon, y = m.groups()
        months = {
            "jan": "01", "feb": "02", "mar": "03", "apr": "04",
            "may": "05", "jun": "06", "jul": "07", "aug": "08",
            "sep": "09", "oct": "10", "nov": "11", "dec": "12",
        }
        mn = months.get(mon.lower())
        if mn:
            return f"{y}-{mn}-{int(d):02d}"
    return None


def _normalise_status(v: Any) -> str:
    if not v:
        return "active"
    s = str(v).strip().lower()
    if s in ("active", "activated", "a"):
        return "active"
    if s in ("inactive", "deactivated", "deact", "i"):
        return "inactive"
    if s in ("suspended", "hold", "h"):
        return "suspended"
    if s in ("expired", "exp", "e"):
        return "expired"
    if s in ("cancelled", "canceled", "terminated", "c"):
        return "cancelled"
    return "active"


def _fuzzy_map(headers: list[str]) -> dict[str, str | None]:
    """Heuristic column → customer-field mapping for Hathway's Customer Master export."""

    def norm(s: str) -> str:
        return re.sub(r"[^a-z0-9]", "", s.lower())

    idx: dict[str, str] = {norm(h): h for h in headers}

    def find(*cands: str) -> str | None:
        for c in cands:
            k = norm(c)
            if k in idx:
                return idx[k]
        for c in cands:
            k = norm(c)
            for hk, hv in idx.items():
                if k in hk:
                    return hv
        return None

    return {
        "full_name":         find("customer name", "name", "subscriber name", "customer", "full name"),
        "phone":             find("mobile number", "mobile", "rmn", "phone", "contact"),
        "address":           find("customer address", "address", "installation address"),
        "area":              find("area", "locality", "city", "town"),
        "stb_number":        find("stb number", "stb no", "stb", "settop box"),
        "vc_number":         find("vc number", "vc id", "vc no", "vc", "vcid", "vc/mac id"),
        "account_no":        find("account no", "account number", "customer a/c no", "acno"),
        "current_plan":      find("pack name", "package", "current plan", "plan name", "scheme name"),
        "plan_expiry":       find("plan end date", "end date", "expiry date", "valid upto", "plan expiry"),
        "service_started_at": find("service date", "start date", "service start", "pack start"),
        "installation_date": find("installation date", "install date"),
        "monthly_amount":    find("pack price", "monthly amount", "amount", "mrp", "price"),
        "status":            find("status", "active status", "subscription status"),
    }


# ---------------------------------------------------------------------------
# Main action
# ---------------------------------------------------------------------------

async def perform_customer_master_sync(
    agent: "HathwayAgent",
    network_id: str,
    job_id: str,
) -> dict[str, Any]:
    """
    Download the Customer Master Summary Excel from Hathway and upsert
    all customer rows into public.customers.

    Accepts the HathwayAgent (not just the page) so it can call
    agent.dismiss_all_modals() — crucial because the portal shows a
    promotional popup overlay that blocks form submissions on the report page.
    """
    page = agent.page
    log_tag = f"cms_sync[{network_id[:8]}]"
    _log.info(f"{log_tag} starting")
    shots: list[str] = []

    # ── 1. Navigate to the report page ──────────────────────────────────────
    ok = await agent.navigate_post_login(REPORT_RELATIVE)
    if not ok:
        return {"success": False, "message": "session lost navigating to CMS report", "screenshots": shots}

    # ── 2. Dismiss ALL modals (promo popups, OTP, etc.) ─────────────────────
    # The Hathway portal often shows a Kannada-music (or similar) promotional
    # popup that uses ASP.NET Modal Popup Extender. While the MPE is active,
    # the underlying form is inert — button clicks won't trigger postbacks.
    dismissed = await agent.dismiss_all_modals(max_rounds=6)
    if dismissed:
        _log.info(f"{log_tag} dismissed modals: {dismissed}")
        await asyncio.sleep(1.0)

    shots.append(await capture(page, "cms_01_form", job_id))

    # ── 3. Download the Excel ────────────────────────────────────────────────
    local_path: str | None = None
    try:
        file_bytes, content_type = await _click_and_capture_file(
            page, GENERATE_EXCEL_BTN, log_tag, timeout_s=180
        )
    except (asyncio.TimeoutError, Exception) as exc:
        shots.append(await capture(page, "cms_02_download_fail", job_id))
        return {"success": False, "message": f"download failed: {exc}", "screenshots": shots}

    # Save to a temp file so the parser can seek/re-read as needed
    suffix = ".xlsx" if "openxml" in content_type else ".xls"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(file_bytes)
        local_path = tmp.name
    _log.info(f"{log_tag} saved → {local_path}")

    # ── 4. Parse the file ────────────────────────────────────────────────────
    rows: list[tuple[Any, ...]] = []
    parse_errors: list[str] = []

    with open(local_path, "rb") as f:
        magic = f.read(4)

    is_xlsx = magic.startswith(b"PK\x03\x04")
    is_xls  = magic.startswith(b"\xD0\xCF\x11\xE0")

    if is_xlsx:
        try:
            from openpyxl import load_workbook
            wb = load_workbook(filename=local_path, read_only=True, data_only=True)
            ws = wb.active
            rows = list(ws.iter_rows(values_only=True))
            wb.close()
            _log.info(f"{log_tag} parsed as XLSX ({len(rows)} rows)")
        except Exception as exc:
            parse_errors.append(f"xlsx: {exc}")

    if not rows and is_xls:
        try:
            import xlrd
            wb_xls = xlrd.open_workbook(local_path)
            sheet = wb_xls.sheet_by_index(0)
            rows = [tuple(sheet.row_values(i)) for i in range(sheet.nrows)]
            _log.info(f"{log_tag} parsed as XLS via xlrd ({len(rows)} rows)")
        except Exception as exc:
            parse_errors.append(f"xls: {exc}")

    if not rows:
        # Hathway sometimes serves TSV with an .xls extension
        try:
            import csv
            with open(local_path, "r", encoding="utf-8", errors="replace") as f:
                sample = f.read(2048)
                f.seek(0)
                delim = "\t" if sample.count("\t") > sample.count(",") else ","
                reader = csv.reader(f, delimiter=delim)
                rows = [tuple(row) for row in reader]
            _log.info(f"{log_tag} parsed as {'TSV' if delim == chr(9) else 'CSV'} ({len(rows)} rows)")
        except Exception as exc:
            parse_errors.append(f"tsv: {exc}")

    # Clean up temp file
    try:
        os.unlink(local_path)
    except Exception:
        pass

    if not rows:
        shots.append(await capture(page, "cms_03_parse_fail", job_id))
        return {
            "success": False,
            "message": f"could not parse file. Tried: {'; '.join(parse_errors)}",
            "screenshots": shots,
        }

    # ── 5. Map columns & upsert ──────────────────────────────────────────────
    # Find header row (first row with 3+ non-empty cells)
    header_idx = 0
    for i, r in enumerate(rows):
        if sum(1 for c in r if c is not None and str(c).strip()) >= 3:
            header_idx = i
            break

    headers = [str(c).strip() if c is not None else "" for c in rows[header_idx]]
    body = [r for r in rows[header_idx + 1:] if any(c is not None and str(c).strip() for c in r)]
    mapping = _fuzzy_map(headers)

    _log.info(f"{log_tag} {len(body)} data rows · {len(headers)} cols")
    _log.info(f"{log_tag} column map: {mapping}")

    if not mapping.get("stb_number"):
        return {
            "success": False,
            "message": f"STB column not found in headers: {headers}",
            "screenshots": shots,
        }

    stb_idx = headers.index(mapping["stb_number"])
    client = get_client()
    records: list[dict] = []
    skipped = 0

    for r in body:
        row_dict = {headers[i]: r[i] for i in range(min(len(headers), len(r)))}
        stb_raw = r[stb_idx] if stb_idx < len(r) else None
        if not stb_raw or not str(stb_raw).strip():
            skipped += 1
            continue

        customer: dict = {
            "network_id": network_id,
            "stb_number": str(stb_raw).strip(),
            "full_name":  (str(row_dict.get(mapping.get("full_name") or "", "") or "").strip() or "Unnamed"),
            "phone":      (str(row_dict.get(mapping.get("phone") or "", "")      or "").strip() or "0000000000"),
            "address":    (str(row_dict.get(mapping.get("address") or "", "")    or "").strip() or "—"),
        }
        for field in ("area", "vc_number", "account_no", "current_plan"):
            if mapping.get(field):
                customer[field] = str(row_dict.get(mapping[field], "") or "").strip() or None
        for date_field in ("plan_expiry", "service_started_at", "installation_date"):
            if mapping.get(date_field):
                customer[date_field] = _parse_date(row_dict.get(mapping[date_field]))
        if mapping.get("monthly_amount"):
            customer["monthly_amount"] = _parse_num(row_dict.get(mapping["monthly_amount"]))
        if mapping.get("status"):
            customer["status"] = _normalise_status(row_dict.get(mapping["status"]))
        records.append(customer)

    # Batch upsert in chunks of 100
    BATCH = 100
    upserted = 0
    for i in range(0, len(records), BATCH):
        chunk = records[i: i + BATCH]
        try:
            client.table("customers").upsert(
                chunk, on_conflict="network_id,stb_number"
            ).execute()
            upserted += len(chunk)
        except Exception as exc:
            _log.warning(f"{log_tag} batch {i // BATCH} upsert failed: {exc}")
            skipped += len(chunk)

    shots.append(await capture(page, "cms_03_done", job_id))
    _log.info(f"{log_tag} done — upserted={upserted} skipped={skipped}")
    return {
        "success": True,
        "message": f"customer master sync: ↻{upserted} ⊘{skipped}",
        "upserted": upserted,
        "skipped": skipped,
        "total_rows": len(body),
        "screenshots": shots,
    }
