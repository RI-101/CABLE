"""
Main TV → Add Plan: capture the plan-selection popup DOM.
This maps the final activation flow.
"""

from __future__ import annotations

import asyncio
import json
import sys
from datetime import datetime
from urllib.parse import urljoin
from dotenv import load_dotenv

load_dotenv()

from utils.logger import get_logger
from utils.supabase_client import get_client
from utils.encryption import decrypt
from utils.screenshot import capture
from hathway_agent import HathwayAgent

_log = get_logger("add-plan")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"
STB = "N70195466134"


async def main():
    client = get_client()
    row = (
        client.table("networks")
        .select("hathway_username_encrypted, hathway_password_encrypted")
        .eq("id", NETWORK).limit(1).execute().data[0]
    )
    u, p = decrypt(row["hathway_username_encrypted"]), decrypt(row["hathway_password_encrypted"])
    agent = HathwayAgent(NETWORK, u, p)
    await agent.start()
    await agent.ensure_logged_in()

    home = urljoin(agent.page.url, "Home.aspx")
    await agent.page.goto(home, wait_until="networkidle")
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()
    ap = urljoin(agent.page.url, "frmAssignPlan.aspx")
    await agent.page.goto(ap, wait_until="networkidle")
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    await agent.page.evaluate("""() => {
        const el = document.querySelector('#MasterBody_txtSearchParam');
        if (el) { el.removeAttribute('readonly'); el.focus(); }
    }""")
    await agent.page.fill("#MasterBody_txtSearchParam", STB, timeout=5000)
    await agent.page.click("#MasterBody_btnSearch", force=True, timeout=5000)
    await agent.page.wait_for_load_state("networkidle", timeout=15_000)
    await asyncio.sleep(2)
    await agent.dismiss_all_modals()

    _log.info("clicking Main TV tab")
    await agent.page.click("#MasterBody_lnkAddon1", force=True, timeout=5000)
    await agent.page.wait_for_load_state("networkidle", timeout=10_000)
    await asyncio.sleep(2)
    await agent.dismiss_all_modals()
    await capture(agent.page, "ap_popup_01_main_tv")

    _log.info("clicking Add Plan (btnOpenAddPopup)")
    await agent.page.click("#MasterBody_btnOpenAddPopup", force=True, timeout=5000)
    try:
        await agent.page.wait_for_load_state("networkidle", timeout=10_000)
    except Exception:
        pass
    await asyncio.sleep(2.5)
    await capture(agent.page, "ap_popup_02_add_plan_raw")

    # Don't dismiss this one — we WANT to see the popup
    info = await agent.page.evaluate("""() => {
        const isVis = (el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && el.offsetParent !== null;
        };
        return {
            url: location.href,
            inputs: Array.from(document.querySelectorAll('input, select, textarea')).filter(isVis).map(el => ({
                tag: el.tagName.toLowerCase(),
                type: el.getAttribute('type'),
                id: el.id || null,
                name: el.getAttribute('name'),
                placeholder: el.getAttribute('placeholder')
            })),
            buttons: Array.from(document.querySelectorAll('input[type="submit"], input[type="button"], input[type="image"], button')).filter(isVis).map(b => ({
                type: b.getAttribute('type'),
                id: b.id || null,
                text: (b.innerText || b.value || '').trim().slice(0, 60)
            })),
            dropdowns: Array.from(document.querySelectorAll('select')).filter(isVis).map(s => ({
                id: s.id || null,
                option_count: s.options.length,
                options: Array.from(s.options).slice(0, 200).map(o => ({
                    value: o.value, text: (o.text || '').trim().slice(0, 100)
                }))
            })),
            panels_with_addplan_keywords: Array.from(document.querySelectorAll('[id*="pnl" i], [id*="Panel" i]')).filter(isVis).filter(p => {
                const t = (p.innerText || '').toLowerCase();
                return /add|plan|cart|pack|select|bouquet/.test(t);
            }).slice(0, 15).map(p => ({
                id: p.id || null,
                heading: (p.innerText || '').trim().slice(0, 120)
            })),
            tables_in_popup: Array.from(document.querySelectorAll('table')).filter(t => {
                if (!isVis(t)) return false;
                const txt = (t.innerText || '').toLowerCase();
                return /plan|pack|alacart|broadcaster|channel/.test(txt) && t.rows.length > 1;
            }).slice(0, 5).map(t => ({
                id: t.id || null,
                rows: t.rows.length,
                cols: t.rows[0] ? t.rows[0].cells.length : 0,
                headers: t.rows[0] ? Array.from(t.rows[0].cells).map(c => (c.innerText || '').trim().slice(0, 30)) : [],
                sample: Array.from(t.rows).slice(1, 4).map(r => Array.from(r.cells).map(c => (c.innerText || '').trim().slice(0, 50)))
            }))
        };
    }""")

    out = f"add_plan_popup_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump(info, f, indent=2)

    print()
    print(f"URL: {info['url']}")
    print(f"Visible inputs:  {len(info['inputs'])}")
    print(f"Visible buttons: {len(info['buttons'])}")
    print(f"Visible dropdowns: {len(info['dropdowns'])}")
    print()
    print("PANELS containing add/plan/pack:")
    for p in info["panels_with_addplan_keywords"]:
        print(f"  #{p['id'] or '-':40} heading={p['heading']!r}")
    print()
    print("DROPDOWNS (non-language):")
    for d in info["dropdowns"]:
        if d["id"] != "ddlLang" and d["option_count"] > 1:
            print(f"  #{d['id']} ({d['option_count']} options)")
            for opt in d["options"][:20]:
                print(f"    [{opt['value']}] {opt['text']}")
    print()
    print("BUTTONS in popup state (MasterBody only, those not seen before):")
    KNOWN = {
        "MasterBody_btnSearch", "MasterBody_btnDeact", "MasterBody_btnTerminate",
        "MasterBody_BtnRetract", "MasterBody_btnFaulty", "MasterBody_btnQuickpay",
        "MasterBody_btnCustomerReceipt", "MasterBody_btnBulkCancel", "MasterBody_BtnPopAlign",
        "MasterBody_btnQuickRecharge", "MasterBody_btnOrderStatus", "MasterBody_btnInProcess",
        "MasterBody_btnlast5transaction", "MasterBody_btnBouquetIdRefr",
        "MasterBody_btnAutoRenewal", "MasterBody_btnOpenAddPopup",
        "MasterBody_btnaddFOCPlan", "MasterBody_btnReset", "ImgNotification"
    }
    for b in info["buttons"]:
        if (b.get("id") or "").startswith("MasterBody_") and b["id"] not in KNOWN:
            print(f"  [{b['type'] or '-':6}] #{b['id']:55} text={b['text']}")
    print()
    print("TABLES with plans/packs visible:")
    for t in info["tables_in_popup"]:
        print(f"  #{t['id'] or '-'} {t['rows']}x{t['cols']}")
        print(f"    headers: {t['headers']}")
        for row in t["sample"][:3]:
            print(f"    {row}")
    print()
    print(f"Full DOM → {out}")
    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
