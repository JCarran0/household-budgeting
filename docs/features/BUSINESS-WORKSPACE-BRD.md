# Business Workspace — Business Requirements Document

**Status:** v1 shipped; v1.1 (§7 Month-End Close & Safe-to-Transfer) Draft, except §7.9 Marketing Allowance (built ahead, 2026-12-01)
**Author:** Jared Carrano
**Date:** 2026-06-05 (v1.0) · 2026-11-09 (v1.1) · 2026-12-01 (v1.2, §7.9) · 2026-12-02 (D1 amended: card paid from checking) · 2026-12-03 (REQ-034b remittance ACH fees) · 2026-12-08 (§7.11 resolved)
**Version:** 1.2

---

## 1. Summary

A separate, fully-isolated **business workspace** alongside the existing family workspace, reached by an in-app workspace switcher (one login, no logout). The business workspace reuses Plaid sync, the transaction list, and tag-based categorization, but replaces the family budgeting surfaces with a single new capability: a **monthly client royalty statement** (PDF to send the client, CSV for records), derived from tagged transactions. Scoped to one business (Out of Touch Media, LLC) and one client (Dream Big Publishing, LLC) in v1.

## 2. Background

Out of Touch Media is a royalty pass-through. Amazon KDP deposits book royalties into the business's Chase account; OoT keeps a flat **5% commission** and remits the remainder to its client. Each month OoT produces a royalty statement — currently built from a Wave transaction export feeding a Google Sheet — and uses it to (a) send the client a statement and (b) know the exact amount to wire.

Wave is removing transaction sync, breaking the pipeline. The family app already has the load-bearing pieces: Plaid sync, per-`familyId` data isolation, a per-family category hierarchy, tagging, and auto-categorize rules. Modeling "business" as a second isolated workspace lets us replace Wave's role (sync + categorized export) plus generate the client statement, without standing up a new app or new infrastructure.

Critically, the Amazon money is **held in trust** — it is a liability passing through, **not** OoT's income; the remittance is **not** an expense. OoT's only real revenue is the 5% commission (plus any charges it bills the client). The business workspace therefore is a **trust ledger + statement generator**, not a budget, and intentionally does not reuse family budgeting semantics.

## 3. Requirements

### 3.1 Workspaces & Switching

**REQ-001:** A user may belong to more than one workspace. A workspace is the existing per-`familyId` partition; "family" and "business" are two workspaces owned by the same person.

**REQ-002:** The app provides a workspace switcher (header control) that changes the active workspace without logging out. After switching, all data, navigation, and reports reflect only the active workspace.

**REQ-003:** The active workspace is authoritative for every request — a user acting in the business workspace cannot read or write family data in the same session, and vice versa.

**REQ-004:** A user with access to only one workspace sees no switcher (or an inert one); the feature must not change the experience for single-workspace users.

### 3.2 Data Isolation

**REQ-005:** All business data (transactions, accounts, Plaid items, categories, tags, auto-categorize rules, statements) is stored under the business workspace's `familyId` and is never readable from the family workspace, using the same partitioning that isolates families today.

**REQ-006:** The Plaid connection for the Chase business account belongs to the business workspace only; its access token, item, and sync cursor are stored under the business `familyId`.

**REQ-007:** Resource limits and counters that are currently global must be scoped per workspace so business activity does not consume the family's allowance:
- Chatbot monthly cost cap (today `chatbot_costs_{month}`, global) → scoped per workspace.
- Auth rate-limit / lockout state must not let business-account login attempts lock out the family account (or vice versa).

### 3.3 Business Category Seed (Trust-Ledger Taxonomy)

**REQ-008:** A newly created business workspace is seeded with a trust-ledger category set, **not** the family INCOME/EXPENSES/SAVINGS seed. The seed distinguishes at least these roles:
- **Trust royalty inflow** — Amazon KDP deposits held in trust.
- **Remittance** — funds paid out to the client.
- **Billable to client** — charges OoT bills the client, sub-typed (e.g., Book Report, Book Purchase, Book Shipping).
- **Overhead** — OoT business expenses absorbed (e.g., bank fees, software subscriptions), not billed to the client.
- **Commission / revenue** — OoT's earned commission.

**REQ-009:** Each transaction-derived input to the statement is determined by its assigned category/tag, not by hard-coded merchant logic.

### 3.4 Plaid Sync & Transactions

**REQ-010:** The business workspace can connect the Chase business account via Plaid Link and sync its transactions, using the same sync mechanism as the family workspace.

**REQ-011:** Each Amazon KDP deposit syncs as an individual transaction (the statement itemizes deposits per row; deposits must not be pre-aggregated).

**REQ-012:** Auto-categorize rules are available in the business workspace and can tag recurring transactions (e.g., descriptions containing `AMAZON` → trust royalty inflow; known subscriptions → overhead).

### 3.5 Client Royalty Statement — Computation

**REQ-013:** A statement is generated for a chosen calendar month and includes the trust-royalty-inflow transactions dated within that month.

**REQ-014:** For each included deposit, the statement **displays** per row:
- **Commission** = `commissionRate × depositAmount`, rounded to cents for display (v1 `commissionRate` = 5%).
- **Client royalty** = `depositAmount − commission`, for display.

**REQ-015:** **Royalty Subtotal** = `round( Σ(depositAmount) × (1 − commissionRate) )` — computed from the **full-precision aggregate and rounded once**, NOT the sum of the per-row *rounded* royalties. This matches the legacy Google-Sheet statement (payment 068: `round(96,665.49 × 0.95) = 91,832.22`), where summing the 16 displayed royalties instead yields `91,832.23`. The per-row figures are presentation-only; the subtotal is authoritative for the remittance, and the column may differ from the subtotal by accumulated rounding (an accepted, pre-existing quirk of the client's statements).

**REQ-016:** **Other fees & charges** = transactions tagged *billable to client* within the period, grouped and summed by billable sub-type. Each configured sub-type line appears on the statement even when its total is `$0.00`.

**REQ-017:** **Remittance total** (the amount to send the client) = `Royalty Subtotal − Σ(other fees & charges)`.

**REQ-018:** Overhead-tagged and commission/revenue transactions are excluded from the statement entirely.

**REQ-019:** The remittance total is the amount OoT *will* pay the client; the actual outbound payment is executed manually outside the app (see Out of Scope) and is not required for the statement to be valid.

### 3.6 Client Royalty Statement — Content & Numbering

**REQ-020:** The statement header carries static workspace configuration: the business name/address and the client name/company/address. These are entered once per workspace, not per statement.

**REQ-021:** Each statement has a **payment number** that auto-increments from the last stored statement (e.g., 068 → 069) and is editable before finalizing.

**REQ-022:** Each statement records a payment date (defaulting to the generation date) and the period it covers.

**REQ-023:** The statement presents, at minimum: per-deposit rows (disbursement date, Amazon payout, commission, client royalty), the royalty subtotal, the itemized other-fees-&-charges section, and the final remittance total.

### 3.7 Statement Persistence

**REQ-024:** Generated statements are persisted as records under the business workspace (e.g., `statements_{familyId}`), including the payment number, dates, period, the line items as generated, and the final remittance total.

**REQ-025:** A persisted statement renders identically when re-opened later, even if its source transactions are subsequently re-tagged or edited (the stored statement is the source of truth for what was sent).

**REQ-026:** The payment-number counter derives from the latest persisted statement.

### 3.8 Statement Output

**REQ-027:** A statement can be exported as a **PDF** suitable to send to the client (the client-facing document).

**REQ-028:** A statement can be exported as a **CSV** for the user's own records / spreadsheet import.

### 3.9 Feature Gating

**REQ-029:** In the business workspace, family-only surfaces are hidden: trips, tasks, projects, wishlist, budgets, Budget vs. Actuals, savings/rollover, and the family dashboard KPIs.

**REQ-030:** In the family workspace, the business statement surface is hidden.

**REQ-031:** Shared surfaces that are workspace-agnostic (transaction list, categories, accounts, Plaid sync, auto-categorize rules) remain available in both, scoped to the active workspace.

## 4. Assumptions

- One business and one client in v1. A future second client is hedged by an optional `clientId` tag (zero-cost seam), but per-client sub-ledgers are not built.
- `commissionRate` is a single flat rate (5%) stored as workspace/client configuration, applied uniformly to every deposit; it does not vary per deposit or over history in v1.
- Commission is rounded to cents **per row**; the client royalty is the per-row remainder (matches the current Google Sheet output, e.g., `$70,220.83 → $3,511.04` commission → `$66,709.79` royalty).
- "Other fees & charges" are always sourced from tagged transactions, never hand-entered.
- The trust money is pass-through and is never treated as OoT income or expense in any aggregation; only commission (and billable charges) represent OoT revenue.
- A statement period is a single calendar month.
- Currency is USD, consistent with the rest of the app.
- The business workspace's Chase account is supported by Plaid and provides per-deposit granularity comparable to the existing Wave export.
- The user provisions their own business workspace (no public sign-up / multi-tenant onboarding flow is implied).

## 5. Open Questions

- **PDF fidelity.** Should the PDF reproduce the current Google Sheet layout/branding closely, or is a clean equivalent acceptable? (It is client-facing, so this matters.) — defer exact design to the plan.
- **Billable sub-types — fixed or configurable.** Are Book Report / Book Purchase / Book Shipping a fixed set, or should the workspace let the user define billable sub-types? v1 default: fixed set matching today's statement.
- **Disbursement date vs. bank-posted date.** The statement groups by "KDP Disbursement Date"; whether that always equals the Plaid transaction date, or needs a separate captured field, is unconfirmed.
- **Statement editing/voiding.** Can a finalized statement be corrected or voided after persistence, and does that consume/skip a payment number? — defer.
- **Plaid item billing.** Adding the Chase business account as a second Plaid item may carry incremental Plaid cost; confirm before launch.
- **Workspace switcher mechanics.** JWT re-issue on switch vs. a separate active-workspace claim — implementation decision for the plan.
- **Provisioning UX.** How a business workspace is created and linked to the existing user (admin action, settings screen, or seed script) — defer to the plan.

## 6. Out of Scope

### v1 (deferred to Phase 2)

- **Manual transactions.** Entering non-Plaid transactions (e.g., home-office write-offs such as internet/office space for tax purposes). Valuable for both workspaces; specced separately in Phase 2.
- ~~**Revenue sweep worksheet.**~~ Redesigned and brought into scope as §7 (v1.1).
- **Tax prep / accountant handoff.** Overhead/expense summaries, Schedule-C-style categorization, year-end export for an accountant.
- **OoT P&L / books.** Any reporting on OoT's own profitability beyond what the statement requires.

### Explicitly excluded (not planned)

- **Payment automation.** The app does not move money. It computes the remittance and generates the statement; the actual ACH/wire to the client is executed manually in the bank. Rationale: for one monthly transfer, programmatic movement of client trust funds adds fiduciary/liability surface far exceeding the time saved. Stripe specifically is the wrong tool (built to collect from customers and pay out to your own account, not relay a third party's funds; the inflow comes from Amazon, not a Stripe charge).
- **Multi-client sub-ledgers.** One client in v1; only a tag-shaped seam is reserved.
- **Multi-currency.** USD only.
- **Public/multi-tenant onboarding.** Workspaces are provisioned for this single user, not opened to external sign-ups.
- **Cross-workspace reporting.** No combined family + business views, totals, or dashboards.

---

## 7. v1.1 — Month-End Close & Safe-to-Transfer

### 7.1 Problem

Each month, after remitting to the client, the owner moves OoT's earnings from the Chase checking account (which holds the client's money) to OoT's Chase savings. The amount is guesswork today. A review of the bank history (Aug 2025 – Nov 2026) found the consequences:

- Transfers happen irregularly (gaps of one to two months), so a "this month's commission minus this month's expenses" figure never matches what is actually available.
- One transfer left checking at $1,020; a card payment two weeks later took it to $499.63, triggering the $15 Chase monthly service fee and a personal top-up. Over 15 months the fee posted **exactly** in the months the minimum daily balance fell below $2,000, and in none of the others.
- Two remittances (#70, #71) were sent at the royalty **subtotal**, $19 more than the statement's remittance total. Nothing in the app noticed.
- Card charges filed directly under `Billable to Client` (no sub-type) were silently dropped from statements rather than flagged.
- KDP deposits arrive about the 29th, slipping into the next month after a weekend or a short month (2025-12-01, 2026-01-02, 2026-03-02). A calendar-month statement would therefore come out empty for February 2027 and doubled for March 2027. The legacy statements followed the deposit batches instead.

### 7.2 Principle

The safe transfer is a **balance-sheet figure, not a P&L figure**: what is in the trust account, minus what belongs to the client, minus the operating floor. Because it reads the balance, it self-corrects for skipped transfers, top-ups, fees and past errors. A P&L bridge (§7.6) is shown beside it as the proof, and the two must agree to the cent. This mirrors the three-way reconciliation used in trust accounting (bank balance = book balance = client ledger). OoT's revenue is its commission (net, as an agent), never the gross deposits.

### 7.3 Decisions (2026-11-09)

| # | Decision |
|---|----------|
| D1 | **Account roles.** Checking (…5083) is the **trust** account. Savings (…6771) is OoT's **operating** account. ~~The business card (…9695) is paid **from savings by autopay**, so no OoT expense is paid from the trust account.~~ **Amended 2026-12-02:** Chase does not offer card autopay from savings, so the business card (…9695) is paid **from checking by autopay**. Checking therefore holds client funds, the floor, OoT's surplus, and the card balance owed. The card is the **only** route by which OoT expenses reach checking; any other OoT expense paid from checking is still an exception (REQ-037). |
| D2 | **Floor = $2,000**, configurable. This is the Chase minimum-daily-balance fee waiver as observed in the history; confirm against the current fee schedule. |
| D3 | **Billable charges require client agreement.** A charge may be deducted from client funds only if it is in a billable sub-type the client has agreed to. ~~Marketing spend (Amazon Ads) is OoT's own overhead; any marketing the client receives is gratis.~~ **Amended 2026-12-01:** the client has agreed (verbally, confirmed by the owner 2026-12-01) that OoT covers the first $500 of marketing each month and that spend above it is deducted on the statement, from November 2026. See §7.9. |
| D4 | **Variances are written off, not re-billed.** The $38 over-remitted on #70/#71 is accepted with a note; issued statements are never edited. |
| D5 | **Owner money is categorized, never left as an uncategorized transfer.** Withdrawals to the owner are *Owner Draw*; deposits from the owner are *Owner Contribution*. Transfers between OoT's own accounts stay neutral *Transfer*. |

### 7.4 Categories & Account Roles

**REQ-032:** *(Marketing built ahead in §7.9; the rest pending.)* The business seed adds two reserved roots, `BIZ_OWNER_DRAW` and `BIZ_OWNER_CONTRIBUTION`, and two Overhead children, *Marketing* and *Research & Software*. Existing workspaces receive them by a one-shot, audit-first migration that also re-parents any user-created marketing category under Overhead.

**REQ-033:** Business settings record each linked account's role: `trust`, `operating`, or `card`. Exactly one account is `trust`. The worksheet does not compute until a trust account is designated. A `card` account also records which account pays it (default: the trust account, per D1); only cards paid from the trust account enter REQ-034a.

### 7.5 Safe-to-Transfer Worksheet

**REQ-034 (amended 2026-12-02, 2026-12-03):** The worksheet shows, as of the last sync:

```
  Trust account balance        (available balance; current if unavailable; the lower if both)
− Client funds held            (REQ-035)
− Card balance owed            (REQ-034a)
− Remittance ACH fees          (REQ-034b)
− Floor                        (D2)
= Safe to transfer
```

Every line links to the transactions or statements behind it.

**REQ-034a:** **Card balance owed** = the current balance of every account with the `card` role whose autopay draws on the trust account, at the last sync. It is the current balance, not the statement balance: it includes charges not yet billed, so a transfer sized today still leaves the floor intact when this cycle's autopay posts and while the next cycle accrues. A card credit balance counts as $0, never as money available to transfer. A card account whose balance is unavailable is a close exception (REQ-037).

**REQ-034b:** **Remittance ACH fees** = $2.50 × the number of remittance ACHs whose fee has not yet posted. The count is deterministic, because a single ACH is capped at $100,000:

- each ACH already sent since the last fee debit posted, plus
- `ceil(remaining ÷ 100,000)` for each non-void statement not yet fully settled (§7.7), where `remaining` is its remittance total less the debits already matched to it, plus
- `ceil(share ÷ 100,000)` for the client's share of trust inflows not yet on any statement (REQ-035), when that share is positive.

Chase bills the month's ACH fees as one debit (`STANDARD ACH PMNTS INITIAL FEE`, with `QTY = n` when n > 1) on the first business day of the next month. That debit pays down this line, and does not raise a close exception (REQ-037). The line shows the count and the rate (e.g. `2 × $2.50`). The unbilled share can only grow by new inflows, which bring in far more than any extra fee, so the estimate never leaves the floor short. The rate is editable in business settings beside the floor.

**REQ-035:** **Client funds held** = Σ remittance totals of non-void statements not yet settled (§7.7) + the client's share of trust inflows not yet on any statement. That share is computed with the REQ-015 rule: `round(Σ payout × (1 − rate))`, minus any agreed billable charges not yet on a statement.

**REQ-036:** If the result is negative, the worksheet shows a **trust shortfall** in place of a transfer amount. That means client money has been spent, so it is presented as an error, not as "$0 available".

**REQ-037:** The worksheet lists **close exceptions** and labels the figure *provisional* while any remain:

- uncategorized transactions in any business account since the close anchor
- a transaction under `Billable to Client` with no sub-type
- a debit in the trust-inflow category, or a credit in a billable category
- pending transactions in the trust account
- a sync older than 24 hours
- a statement with an unresolved settlement variance
- a debit from the trust account that is not a remittance, a transfer between OoT's own accounts, a payment to a `card` account, or the bank's remittance ACH fee (REQ-034b) — that is, an operating expense paid directly from checking (see D1). A `MONTHLY SERVICE FEE` debit is deliberately **not** exempt: it means the floor was breached
- a `card` account whose balance is unavailable at the last sync (REQ-034a)

**REQ-038:** The worksheet is derived on the fly and never stored. When the owner records a transfer, the next sync shows the debit and the worksheet recomputes.

### 7.6 Earnings Proof (P&L Bridge)

**REQ-039:** Beside the worksheet, a bridge from the **close anchor** (a stored date plus the surplus at that date):

```
  Opening surplus at anchor
+ Commission retained          Σ(payout − royaltySubtotal) per statement — NOT sumCommissions (they differ by a cent)
+ Charges recovered            Σ statement charges
+ Owner contributions into the trust account
− Every other debit from the trust account other than remittances (fees, card payments, transfers out, draws)
= Closing surplus              must equal trust balance − client funds held
```

Any difference is shown as *Unexplained* and is itself a close exception.

**REQ-040 (golden fixture):** From the 2026-09-08 transfer (surplus $1,020.00) to the 2026-11-06 sync, the bridge must reproduce the following:

| Line | Amount |
|------|-------:|
| Opening surplus | 1,020.00 |
| Commission retained (#72 $4,294.22 + #73 $5,606.01) | +9,900.23 |
| Charges recovered | +38.00 |
| Owner contribution | +150.00 |
| Card payments | −1,136.91 |
| Bank fees | −20.00 |
| **Closing surplus** | **9,951.32** |

The worksheet check: trust balance 116,446.50 − client funds 106,495.18 = 9,951.32. The $1,877.13 card balance was payable from checking (D1 as amended). Statement #73 ($106,495.18) was still unsettled, so it needed two ACHs (paid 2026-11-06 $100,000.00 and 2026-11-09 $6,495.18), and their $5.00 fee had not posted (REQ-034b). The safe transfer that day was 9,951.32 − 1,877.13 − 5.00 − 2,000.00 = **$6,069.19**. This is the REQ-034 golden figure: the worksheet must reproduce $6,069.19 for the 2026-11-06 sync.

### 7.7 Statement Settlement

**REQ-041:** Each statement has a settlement status — **open**, **paid**, or **variance** — determined by matching `Client Remittance` debits in the trust account to it. One statement may be paid by several ACH debits (amounts over $100,000 are split across business days). The app proposes a match; the owner confirms it. Confirmed matches are stored in a separate append-only record (`statement_settlements_{familyId}`); the statement itself stays immutable (REQ-025).

**REQ-042:** A variance is resolved by **accepting it with a note** (D4) or by a later statement carrying an explicit adjustment line. The issued statement is never edited.

**REQ-043:** The settled date and amount come from the bank, not from `paymentDate`. `paymentDate` remains the date printed on the statement.

### 7.8 Statement Correctness (amends §3.5–3.7)

**REQ-013 (amended):** A statement includes every trust inflow dated on or before a cut-off (default: the generation date) that is not on any non-void statement. A trust inflow may appear on **at most one** non-void statement, enforced under the statements lock. `periodMonth` becomes an editable label. Its default is the month of the earliest included deposit, moved back one month if that deposit falls on days 1–5. Run against the bank history, this rule reproduces every legacy statement grouping, including the 2026-01-02 straggler and the 2026-03-02 / 03-30 split.

**REQ-016 (amended):** Billable amounts are **signed**, so a refund nets against its charge rather than adding to it. A transaction under the billable root with no sub-type **blocks generation** with a message naming the transaction. It is never silently dropped.

**REQ-016a:** A debit in the trust-inflow category (a reversal) blocks generation. It is not converted to a positive payout.

**REQ-025 (amended):** Statements are **voided**, never deleted. A voided statement keeps its record and payment number, shows as void in history, and releases its deposits for a later statement. The delete route is removed.

### 7.9 Marketing Allowance (v1.2 — built ahead of the rest of §7)

Amends D3 and REQ-018. Built before the rest of v1.1 so the November 2026 statement could carry it.

**Decisions (2026-12-01)**

| # | Decision |
|---|----------|
| M1 | OoT covers marketing up to a **monthly allowance** ($500). Spend above it is billed to the client as an Other Fees & Charges line. |
| M2 | **Forward only.** Billing starts with November 2026. September and October 2026 marketing stays OoT overhead and is never billed. |
| M3 | The allowance never produces a credit to the client, and an unused allowance does not carry over. |
| M4 | The statement shows the month's spend and the allowance every month the allowance applies, even when nothing is billed, so the client sees what they received at no charge. |

**REQ-044:** Business settings hold an optional marketing allowance: a monthly amount and the first month it applies (`startMonth`). When unset, marketing is overhead and statements are unchanged. A settings save that omits the allowance keeps the stored one; it is turned off only by an explicit null.

**REQ-045:** The reserved category **Marketing** (`BIZ_OVERHEAD_MARKETING`) is a child of Overhead. For a statement whose period is on or after `startMonth`, the generator sums the period month's transactions in Marketing and its descendants, **signed** (a refund reduces spend), and computes `billable = max(0, spend − allowance)`. The statement stores the breakdown (month, spend, allowance, billable, source transaction ids) and a charge line *Marketing (above monthly allowance)* for `billable`, which the remittance subtracts like any other charge. The preview, PDF and CSV print one explanatory line under the charge (e.g. "November 2026 spend $812.40, less $500.00 monthly allowance at no charge"). The allowance applies **once per calendar month**: generating a second statement whose marketing month is already on a stored statement is refused; deleting that statement frees the month.

**REQ-046:** Periods before `startMonth` carry no marketing block at all, so they generate exactly as before.

**Interaction with the rest of §7, when built:**
- REQ-013 (amended) groups deposits by cut-off rather than calendar month. Marketing stays **calendar-month**: a month's marketing goes on the first statement generated after that month ends, and each month is billed on at most one non-void statement (enforced alongside the deposit rule).
- REQ-025 (amended) replaces delete with void; voiding a statement releases its marketing month the way it releases deposits.
- REQ-035: billable marketing for a completed month not yet on a statement is an agreed billable charge, and reduces client funds held.
- REQ-032's migration must skip Marketing, which `backend/src/scripts/add-marketing-category.ts` already adds.

### 7.10 Out of Scope (v1.1)

- Moving money. The app computes the transfer; the owner makes it.
- A tax reserve recommendation, year-end CPA export, and the P&L report beyond the bridge (still Phase 2+).
- Yield on operating cash, and any treatment of interest earned on client funds.

### 7.11 Open Questions

- ~~**Close anchor.**~~ **Resolved 2026-12-08:** the anchor is 2026-09-08 with an opening surplus of $1,020.00 (the REQ-040 fixture), not statement #68, because owner draws before then are not categorized. It is stored in business settings and editable.
- ~~**Floor.** Should it be a flat $2,000, or $2,000 plus the next ACH fee?~~ **Resolved 2026-12-03:** the floor stays a flat, editable $2,000 (D2), and unposted remittance ACH fees are their own worksheet line (REQ-034b). The ACH split is deterministic (a $100,000 cap per ACH), so the fee is exact rather than a buffer.
- ~~**Settlement match proposal.**~~ **Resolved 2026-12-08:** the app proposes a match when one `Client Remittance` debit, or two, sum to the statement's remittance total exactly and post within 5 business days (weekdays) after the statement's `createdAt`. Anything else, including a variance such as #70/#71, is matched by hand. A proposal is never stored until the owner confirms it (REQ-041).
