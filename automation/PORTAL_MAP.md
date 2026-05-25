# Hathway Connect — Complete Portal Map

> **One-stop reference for every page, button, input, hidden panel, URL, and
> screenshot discovered during automated exploration.**
> Last updated: 2026-05-15 against `Sri Mahalakshmi Cable Network` (account `1339024711`).

For raw JSON DOM dumps, see the matching `*.json` file. For visual
references, see `./screenshots/`.

---

## Table of Contents
1. [Confirmed URL structure](#urls)
2. [Login page](#login)
3. [Home / dashboard](#home)
4. [Pack Management — search](#pack-search)
5. [Customer-found results page](#customer-results)
6. [Service Date dialog (after View)](#service-date)
7. [Modify Customer Detail dialog](#modify)
8. [Persistent OTP modal](#otp)
9. [Promo / splash overlays](#promo)
10. [Hidden activation panels (the un-mapped trigger)](#hidden-panels)
11. [JSON dumps index](#json-index)
12. [Screenshot index](#screenshot-index)

---

<a id="urls"></a>
## 1. URL structure

| URL | Purpose | Domain |
|-----|---------|--------|
| `/Login.aspx` | Login form | `partners.hathway-connect.com` |
| `/GenerateCaptcha.aspx?<token>` | Captcha image src | `partners.hathway-connect.com` |
| `/hathway{N}/Transaction/frmSliderShowPage.aspx` | Post-login splash | `hathway-connect.com` (NO `partners.`) |
| `/hathway{N}/Transaction/Home.aspx` | Dashboard | `hathway-connect.com` |
| `/hathway{N}/Transaction/frmAssignPlan.aspx` | Pack Management (customer search + activate) | `hathway-connect.com` |
| `/hathway{N}/Transaction/TransBalanceManagementPages.aspx` | Wallet/balance | `hathway-connect.com` |
| `/hathway{N}/Transaction/TransBulkPages.aspx` | Bulk operations | `hathway-connect.com` |
| `/hathway{N}/Transaction/frmInventoryManu.aspx` | STB inventory | `hathway-connect.com` |
| `/hathway{N}/Transaction/TransNotificationPages.aspx` | Notifications | `hathway-connect.com` |
| `/hathway{N}/Transaction/frmSelfcare.aspx` | Self care | `hathway-connect.com` |
| `/hathway{N}/Master/mstHelpDeskPages.aspx` | Help desk | `hathway-connect.com` |
| `/hathway{N}/Master/mstTicketMenu.aspx` | Tickets | `hathway-connect.com` |
| `/hathway{N}/Master/mstLCOAdminPages.aspx` | LCO Admin | `hathway-connect.com` |
| `/hathway{N}/Master/frmDashboard_hwc.aspx` | Master dashboard | `hathway-connect.com` |
| `/hathway{N}/Master/frmgstn.aspx` | GSTN setup | `hathway-connect.com` |
| `/hathway{N}/Reports/rptSelfHelpTool.aspx` | Self-help report | `hathway-connect.com` |
| `/hathway{N}/Reports/rptnoncasreport.aspx` | Non-CAS report | `hathway-connect.com` |
| `/hathway{N}/Reports/rptHwaylcolegelDet.aspx` | Legal details | `hathway-connect.com` |
| `/hathway{N}/Reports/rptEcafCustDetails.aspx?vc=<VC>` | E-CAF report for a subscriber | `hathway-connect.com` |

`{N}` is a versioned load-balancer subpath (`hathway1`...`hathway8` observed). NEVER hardcode — derive from current `page.url`.

---

<a id="login"></a>
## 2. Login page

**URL:** `https://partners.hathway-connect.com/Login.aspx`
**Screenshot:** `screenshots/login_inspect_20260514T173428.png`
**Raw DOM:** `login_inspect_20260514T173428.json`

### Visible inputs

| ID | Type | Purpose |
|----|------|---------|
| `#txtUsername` | text | Hathway account ID (e.g. `1339024711`) |
| `#txtPassword` | password | Account password |
| `#txtcaptcha` | text | 6-digit captcha |
| `#imgCaptcha` | img | Captcha image — `src=/GenerateCaptcha.aspx?<token>`, 110x30 px |
| `#imgcatcharefresh` | image | Refresh captcha icon |
| `#ibtLogIn` | input[type=image] | **Login submit** (image button, not regular submit) |
| `#lnkforgot` | image | Forgot Password link |

### Hidden but present (used by ASP.NET)

`__VIEWSTATE`, `__VIEWSTATEGENERATOR`, `__VIEWSTATEENCRYPTED`, `__EVENTTARGET`, `__EVENTARGUMENT`, `hdnWebUrl`, `g-recaptcha-response` (invisible reCAPTCHA — currently passes)

### Captcha

- Image is 6 italic digits, green color, white background, no obfuscation
- Solved by `ddddocr` library with right-edge crop (icon removal) → **100% accuracy in testing**
- Wired in `actions/login.py` and `utils/captcha.py`

---

<a id="home"></a>
## 3. Home / dashboard

**URL:** `/hathway{N}/Transaction/Home.aspx`
**Screenshot (CLEAN):** `screenshots/aggressive_03_final_20260514T183023.png` ← all red tiles visible
**Screenshot (with promo):** `screenshots/home_final_20260514T180442.png`
**Raw DOM:** `home_map_7248c0b4_20260514T180442.json`

### Navigation menu links (non-postback)

| Text | href |
|------|------|
| Home | `../Transaction/Home.aspx` |
| Self Help / Reports | `../Reports/rptSelfHelpTool.aspx` |
| Dashboard (master) | `../Master/frmDashboard_hwc.aspx` |
| **Pack Management** | `../Transaction/frmAssignPlan.aspx` |
| Balance Management | `../Transaction/TransBalanceManagementPages.aspx` |
| Bulk operations | `../Transaction/TransBulkPages.aspx` |
| Help Desk | `../Master/mstHelpDeskPages.aspx` |
| Tickets | `../Master/mstTicketMenu.aspx` |
| Non-CAS Report | `../Reports/rptnoncasreport.aspx` |
| Inventory | `../Transaction/frmInventoryManu.aspx` |
| Notifications | `../Transaction/TransNotificationPages.aspx` |
| LCO Admin | `../Master/mstLCOAdminPages.aspx` |
| Self Care | `frmSelfcare.aspx` |
| GSTN | `../Master/frmgstn.aspx` |
| Legal | `../Reports/rptHwaylcolegelDet.aspx` |

### Header info (always visible)

- `Welcome <NETWORK NAME> (<account_id>)` — top right
- `Actual Balance : ₹<amount>` — operator wallet
- `Inventory Balance : <number>`
- `Last Login : <timestamp>`
- `Session Time Left HH:MM` — countdown, ~10 minutes
- Change Password | Signout | Language dropdown

---

<a id="pack-search"></a>
## 4. Pack Management — search form

**URL:** `frmAssignPlan.aspx`
**Screenshot:** `screenshots/rs_04_assignplan_clean_20260514T182108.png`
**Raw DOM:** `assignplan_map_7248c0b4_20260514T180618.json`

### Search form selectors

| Selector | Type | Purpose |
|----------|------|---------|
| `#MasterBody_rdoSearchParamType_0` | radio | Search by **VC/Mac ID/VM/JVM** (default) |
| `#MasterBody_rdoSearchParamType_1` | radio | Search by **Account No** |
| `#MasterBody_rdoSearchParamType_2` | radio | Search by **RMN** (registered mobile) |
| `#MasterBody_rdoSearchParamType_3` | radio | Search by **NAME** |
| `#MasterBody_txtSearchParam` | text | **Search input** — `readonly="readonly"` by default; remove via JS before `fill()` |
| `#MasterBody_btnSearch` | submit | **Search** submit button (force-click — `<hr>` overlay intercepts) |

### Filling gotcha

The search input is read-only until focused (anti-bot pattern):
```js
el.removeAttribute('readonly');
el.focus();
```
Then `page.fill()` works. The Search button is intercepted by an `<hr>` element — use `force=True`.

---

<a id="customer-results"></a>
## 5. Customer-found results page

After clicking Search with a valid VC/STB, the same page rerenders with customer details.

**Screenshot:** `screenshots/rs_07_search_results_raw_20260514T182110.png`
**Raw DOM:** `results_map_7248c0b4_20260514T182111.json`

### Customer info displayed

| Field | Sample value |
|-------|-------------|
| Customer A/C No | `1339091155` |
| Customer Name | `SRI MAHALAKSHMI CABLE NETWORK SHASHIDHARMURTHY` |
| Customer Mobile | `9886049898` |
| Email Id | `ABC@GMAIL.COM` |
| Customer Address | `SITE, 14TH CROSS, MAHALAKSHMI...` |
| BO | `23` |

### TV details table (single row per STB)

Columns: `TV# | VC | Wifi | STB# | Status | Service Date | Activation Date | Hold | ...`

For sample STB `N70195466134`:
- VC: `N70195466134`
- STB#: `TVN30094146`
- Status: `ACTIVE`

### Visible buttons on results page

| ID | Text | What it does |
|----|------|--------------|
| `#MasterBody_btnSearch` | Search | Re-runs search |
| `#MasterBody_GridVC_btnServiceDt_0` | View | Opens [Service Date dialog](#service-date). `_0` = row index. |
| `#MasterBody_btnModifyCust` | Modify Customer Detail | Opens [LCO profile editor modal](#modify) |

### Tabs (one is `lnkDetail`, other suspected un-clickable text)

| ID | Text | href |
|----|------|------|
| `#MasterBody_lnkDetail` | Customer Details | PostBack `ctl00$MasterBody$lnkDetail` |
| (text only, no ID) | Add TV | Not a real link — text label in tab UI |

### External link in row

`href=../Reports/rptEcafCustDetails.aspx?vc=N70195466134` — E-CAF (Customer Application Form) report.

---

<a id="service-date"></a>
## 6. Service Date confirmation dialog (after clicking View)

**Screenshot:** `screenshots/pm_01_after_view_20260514T182352.png`
**Trigger:** Click `#MasterBody_GridVC_btnServiceDt_0`

### Dialog content (for sample subscriber)

| Field | Value |
|-------|-------|
| Service Creation Date | `23/8/2022` |
| Account Number | `1339091155` |
| VC/MAC ID | `N70195466134` |
| Status | `50` (numeric internal code — UI shows `ACTIVE`) |

### Buttons

| ID | Text | What it does |
|----|------|--------------|
| `#MasterBody_btnServicedt` | OK | Closes dialog (NO navigation, NO new content revealed) |

**Verified:** State F (after View→OK) is identical to State A (after initial search). No new visible elements. So View → OK is *not* the activation trigger.

---

<a id="modify"></a>
## 7. Modify Customer Detail dialog

**Screenshot:** `screenshots/deep2_modify_customer_20260515T061505.png`
**Trigger:** Click `#MasterBody_btnModifyCust`

This opens a form for editing the **LCO's own profile** (not the subscriber's). Not relevant for subscriber activation but documented:

Fields seen: First Name, Middle Name, Last Name, Email Id, Mobile Number 1, Mobile Number 2.
Buttons: `Modify` (save), `Cancel`.

---

<a id="otp"></a>
## 8. Persistent OTP modal

Appears on **every page navigation** after login. NOT mandatory — `Cancel` dismisses it.

### Selectors

| ID | Type | Purpose |
|----|------|---------|
| `#txtOTP` | text (placeholder "Enter OTP") | OTP digits |
| `#btnOtpOk` | submit | "Ok" — would submit OTP (we never click this) |
| `#btnOtpCancel` | submit | **"Cancel" — what we click to dismiss** |
| `#MasterBody_lnkResendOtp` (hidden) | a | Resend OTP |

Variant IDs in different states: `#btnOtpOkNew`, `#btnOtpCancelNew`, `#MasterBody_BtnOtpPoupup`.

---

<a id="promo"></a>
## 9. Promo / splash overlays

Three distinct overlays observed across sessions:

### a) Splash slider page (`frmSliderShowPage.aspx`)

Landing page after login. Promotional banner. Has `Skip` link at `Home.aspx` — auto-bypassed by `agent.ensure_on_home()`.

### b) Promo modal on Home (`#pnlhomemage`)

The "Feel the Beat of Kannada Music" video overlay. Wrapped in `pnlhomemage` (z-index 100001) with dark backdrop `mpehomeimage_backgroundElement`. Closed by clicking the **X icon inside the panel** — our `dismiss_all_modals()` handles this via the JS-find-close-element fallback.

### c) Other interstitials

- `#btnSkip` — generic Skip (used for various Hathway promos)
- `#MasterBody_ButtonClaimLater` — claim a benefit later
- `#btnaccetLater` — accept terms later
- `#btnDPASkip` — Data Protection Agreement Skip

**ALL of these are auto-dismissed by `HathwayAgent.dismiss_all_modals()`**, which avoids any `Accept`, `Agree`, `Proceed`, or `Confirm` buttons.

---

<a id="hidden-panels"></a>
## 10. ⚠️ Hidden activation panels — un-mapped trigger

The actual subscriber recharge/cancel/plan-change UI lives in **hidden panels** that are `display:none` until JavaScript reveals them. The button that **triggers** the reveal hasn't been identified yet.

### Hidden panels found in DOM (with their visible titles)

| Panel ID | Title shown when visible |
|----------|--------------------------|
| `#MasterBody_pnlAdd` | Add New Plan |
| `#MasterBody_pnladdplan` | Add New Plan |
| `#MasterBody_pnlAddPlanCart` | Add Plan Cart |
| `#MasterBody_pnlrenewalPlan` | Renewal Pack Status |
| `#MasterBody_pnlCancellPlan` | Cancel Pack Status |
| `#MasterBody_pnlChangeConfirmation` | Confirmation |
| `#MasterBody_pnlChangeplanconfPOP` | Confirmation popup |
| `#MasterBody_pnlOBRMCheckStatus` | Add Plan Pack Status |
| `#MasterBody_pnlMiaOTTTerms` | AGREEMENT (OTT) |
| `#MasterBody_pnlMessageNCFpopup` | NCF Message popup |
| `#pnlMiaTerms` | Model Interconnection Agreement |

### Hidden buttons in these panels (revealed when panels show)

| Button ID | Text | Likely role |
|-----------|------|-------------|
| `#MasterBody_btnfocaddplan` | Add | Add plan to cart |
| `#MasterBody_btnAutoRenewVC` | OK | Confirm auto-renewal |
| `#MasterBody_btnAutoRenewVCClose` | Cancel | Cancel auto-renewal |
| `#MasterBody_btnDuplicatePlans` | OK | Acknowledge duplicate plans warning |
| `#MasterBody_btnPopCnfm` | Confirm | Confirm plan addition |
| `#MasterBody_btnCancleCnf` | Cancel | Cancel plan change |
| `#MasterBody_BtnOtpPoupup` | Confirm | OTP-confirmed actions |
| `#MasterBody_btnQrcodeConfirm` | Yes | QR-code based confirmation |
| `#MasterBody_btnFreeDishCNFyes` / `no` | Yes/No | FreeDish action |
| `#MasterBody_btnBouquetChannelsBack` | Back | Return from bouquet view |
| `#MasterBody_BtnAcceptMiatermsOTT` | Proceed | Accept OTT terms (we'd skip) |
| `#MasterBody_BtnCloseOrderStatus` | Close | Close order status |

### What we don't know yet

- **Which button on the visible results page triggers any of `pnlAdd*` / `pnlrenewalPlan` / `pnlCancellPlan`** to become visible.
- The actual plan dropdown contents (free packs, alacarte packs, base packs).
- The exact submit sequence.

### Best way to find the trigger (without more blind testing)

Open the portal manually in your normal browser. After clicking Search for STB `N70195466134`, do **whatever you normally do next** to recharge that customer. Note the visible text/color of each button you click. Send me screenshots — I'll match them to one of these hidden panels.

---

<a id="json-index"></a>
## 11. JSON dumps index

All in `automation/`:

| File | Size | Contents |
|------|------|----------|
| `login_inspect_20260514T173428.json` | 8 KB | Login page DOM |
| `portal_map_7248c0b4_20260514T174714.json` | 27 KB | Original 1-page exploration |
| `portal_map_7248c0b4_20260514T180028.json` | 17 KB | 3-page walker run |
| `home_map_7248c0b4_20260514T180350.json` | 21 KB | Splash page state |
| `home_map_7248c0b4_20260514T180442.json` | 32 KB | Real Home page with all nav |
| `assignplan_map_7248c0b4_20260514T180618.json` | 81 KB | AssignPlan empty state |
| `results_map_7248c0b4_20260514T182111.json` | **138 KB** | Full DOM after searching real STB ← **most useful** |
| `service_details_7248c0b4_20260514T182234.json` | 95 KB | After clicking View |
| `pack_management_7248c0b4_20260514T182355.json` | 87 KB | After View → OK on dialog |
| `deep_state_7248c0b4_20260515T061031.json` | 99 KB | State-A vs state-F comparison |

To inspect any one:
```bash
.venv/bin/python -m json.tool < <filename>.json | less
```

---

<a id="screenshot-index"></a>
## 12. Screenshot index (key ones)

All in `automation/screenshots/`:

| Stage | Filename pattern |
|-------|------------------|
| Login page before fill | `login_inspect_*.png` |
| Login page error (no submit) | `login_no_submit_*.png` |
| Successful login | `login_success_*.png` |
| Splash with promo | `home_final_*.png`, `post_login_landing_*.png` |
| **Clean Home** (all red tiles!) | `aggressive_03_final_*.png` ← THIS is the one you wanted |
| AssignPlan (search empty) | `rs_04_assignplan_clean_*.png` |
| Search results (real customer) | `rs_07_search_results_raw_*.png` |
| After View click | `pm_01_after_view_*.png` (shows Service Date dialog) |
| After Service Date OK | `pm_03_after_ok_clean_*.png` (identical to results) |
| Modify Customer Detail dialog | `deep2_modify_customer_*.png` |
| Final state after deep exploration | `deep_F_scrolled_top_final_*.png` |

72 screenshots total. View any with `open automation/screenshots/<filename>` on macOS.
