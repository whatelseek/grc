# GRC-12 — Redesign proposal: BIA questionnaire and CIS Controls worksheet

Status: **for review, not implemented.** No file under `frontend/src` is changed on this
branch. Everything here is under `design/GRC-12/`.

Author: Designer. Reviewer: Development Tech Lead.
Baseline reviewed: `claude/confident-hypatia-tjsqqv` @ `6530b63`.

- Annotated concepts: [`concepts/bia-questionnaire.html`](concepts/bia-questionnaire.html),
  [`concepts/cis-worksheet.html`](concepts/cis-worksheet.html) — open in a browser; both
  carry a light/dark toggle and use the real `styles.css` tokens.

---

## 1. Proposed scope

The request left screen scope open. I measured friction by **decisions per sitting** and by
**how far a number sits from the answer that produced it**, and I propose two screens first:

| Order | Screen | Files | Why first |
| --- | --- | --- | --- |
| 1 | BIA/AIA questionnaire | `pages/SurveyPage.tsx`, `components/DamageMatrix.tsx`, `components/QuestionField.tsx`, `components/ResultPanel.tsx` | 80 answers per system in one unbroken scroll, and the score→answer links are actually broken today (§3.1, finding B1) |
| 2 | CIS Controls audit worksheet | `pages/AssessmentPage.tsx`, `components/SafeguardRow.tsx` | 153 safeguards behind 18 manual disclosures, no resumable place, and the one control that rewrites the score sits among controls that only change the view (§3.2, finding C3) |

**Deliberately out of this scope:** `AnalyticsPage`, `ComparePage`, `DashboardPage`,
`FrameworksPage`, `ClientsPage`, `ClientPage`, `UsersPage`, `RemediationPage`. They are
read-mostly tables and charts, they already use the brand tokens correctly, and nobody makes
eighty consecutive judgements on them. `ClientPage` and `RemediationPage` will need small
follow-ups once the two worksheets move (§7); that is a second task, not this one.

**No repaint.** `frontend/src/styles.css` is in good shape — tokens are complete in both
themes, `font-variant-numeric: tabular-nums` is already applied in six places,
`color-scheme` is set per theme, radius and hairlines are consistent, and there are no
shadows. This proposal adds **no new colour, no second typeface, no shadow**. Everything
below is layout, information order, state location, and accessibility.

## 2. Rationale: where the friction actually is

Counted from the shipped template and catalogue, not estimated:

- **BIA, per system: 80 answers.** `backend/app/data/questionnaire_v1.json` — 24 questions
  (16 required) plus 8 damage matrices × 7 outage periods = 56 damage picks. Parts 3 and 4
  are four near-identical 7×4 grids each. All of it renders at once
  (`SurveyPage.tsx:171-202`), with no part in the URL and no place-keeping.
- **CIS, per audit: 153 safeguards across 18 controls** (`backend/app/data/cis_v8.1.2.json`
  — IG1 56, IG2 74, IG3 23). `openControls` starts as `new Set(["1"])`
  (`AssessmentPage.tsx:37`), so auditing IG1 means opening 18 sections by hand, and the
  expansion set is component state — a reload loses your place in a 153-row audit.
- **Both screens hide the trace.** A consultant defending a figure to a client needs to get
  from the number to the answer, the evidence, and the catalogue version. Today: the
  questionnaire's issue anchors land underneath the sticky header (B1), the audit's
  catalogue version is plain text (C6), the "not applicable" exclusions that legitimately
  shrink the denominator are not inspectable at all (C5), and the append-only verdict
  history — the product's proof of traceability — is three disclosures deep (C7).

The two screens are therefore not just the slowest; they are where the product's claim to
be **traceable** (mission property 2) is weakest in the interface, while being correct in
the backend.

## 3. Friction inventory

Each finding is a defect I can point at. `file:line` against `6530b63`.

### 3.1 BIA questionnaire

| # | Finding | Evidence |
| --- | --- | --- |
| **B1** | Issue list links to `#q{code}`, but no `scroll-margin-top` exists anywhere in the stylesheet and `.topbar` is `position: sticky`. Jumping from a score's issue to its question **parks the question under the header**. This is the score→answer path the task asks to keep clear. | `ResultPanel.tsx:76`, `styles.css:207`, no `scroll-margin` in `frontend/src` |
| **B2** | 80 inputs, 6 parts, one scroll. No part navigation, no part in the URL, nothing resumable. A respondent who stops at part 4 restarts at the top. | `SurveyPage.tsx:171-202` |
| **B3** | Issue list is capped at 40 with «…и ещё N» and no way to reach the rest. An early draft of a 16-required/80-answer survey exceeds 40 routinely. | `ResultPanel.tsx:81-83` |
| **B4** | The 24 question fields have no `<label>`; the question text is a `<div>`. The validation message is not tied to the control (`aria-describedby`/`aria-invalid` absent). | `QuestionField.tsx:21,31-56,114` |
| **B5** | Save status is a bare `<span>` with no `aria-live`. Autosave is silent to assistive tech — including «Ошибка сохранения». | `SurveyPage.tsx:131-135` |
| **B6** | «Принять» is a one-way door: it sets `reviewed`, `readOnly` becomes true, and reopen is only offered for `submitted`. No confirmation, no way back in the UI. «Отправить» likewise unconfirmed. | `SurveyPage.tsx:109,136-150` |
| **B7** | The damage pick is a radio whose only visible label is the column header; a filled 7×4 grid reads as dot positions. The **weight** that turns the pick into a score (0.30 … 0.02) is never shown. | `DamageMatrix.tsx:62-101`, `MatrixRow.weight` unused in the view |
| **B8** | Level descriptions are one global toggle opening a wide table — including the operational matrix's 9 per-area descriptions — rather than the description for the cell being chosen. | `DamageMatrix.tsx:35-60` |
| **B9** | The BIA's headline finding — calculated RTO/RPO versus the current capability stated in questions 79–80 — is four unrelated rows in a `<dl>`. No comparison is drawn. | `ResultPanel.tsx:27-48` |
| **B10** | Client context is thin: `h1` is the system name, the client name appears only in breadcrumbs, `assignee_id` exists on the type and is never rendered, and part 6 («заполняет ИТ-владелец») carries no role attribution in the UI. | `SurveyPage.tsx:118-129`, `types.ts:88` |
| **B11** | Warning-vs-todo styling is chosen by sniffing the message for a leading `⚠`. Presentation driven by an emoji inside a data string. | `QuestionField.tsx:114` |

Also noted, **not a design issue but found while reading — for the Tech Lead**: `flush()`
clears `pending.current` *before* awaiting the PATCH (`SurveyPage.tsx:40-52`, identically
`AssessmentPage.tsx:69-82`). On a failed save the queued answers are dropped from the retry
queue while still shown as entered; the next successful flush will not include them. The UI
says «Ошибка сохранения» and the edits are gone on reload. That is a data-loss path on both
worksheets and it should be fixed regardless of this redesign.

### 3.2 CIS Controls worksheet

| # | Finding | Evidence |
| --- | --- | --- |
| **C1** | 18 accordions over 153 safeguards, only control 1 open, no expand-all, expansion in component state and not in the URL. No deep link to a safeguard; a refresh loses your place. | `AssessmentPage.tsx:37,299-352` |
| **C2** | The per-safeguard working fields (owner, due, priority, notes, evidence, history) sit behind a **second** disclosure, so setting an owner is three interactions before the first keystroke. | `SafeguardRow.tsx:112,140-141` |
| **C3** | The target-IG control writes to the assessment (`PATCH /assessments/:id` — it rescopes the denominator and the implementation % for every user) and sits in the same toolbar row, with identical styling, as two purely local view filters. Unconfirmed. | `AssessmentPage.tsx:127-134,239-276` |
| **C4** | Remediation fields render only while `needsWork`. Change a verdict to «Внедрено» and the owner and due date vanish from view while remaining stored. Stored data silently hidden. | `SafeguardRow.tsx:144-179` |
| **C5** | «N неприменимо» is static text. The exclusions that legitimately shrink both sides of the ratio cannot be listed, and no reason is recorded for them. Directly against honest scoring (mission property 5) and traceability (2). | `AssessmentPage.tsx:230-233` |
| **C6** | The pinned catalogue version renders as plain text «каталог v8.1.2» — not a link. A consultant defending a verdict cannot reach the requirement text as it stood. | `AssessmentPage.tsx:178-180` |
| **C7** | Append-only verdict history is a `<details>` inside the second disclosure, with no count visible at rest and no assessment-wide log — although the whole history is already fetched and grouped on load. | `AssessmentPage.tsx:55-62`, `SafeguardRow.tsx:222-238` |
| **C8** | 153 verdict `<select>`s with no label and no `aria-label`: empty accessible name. | `SafeguardRow.tsx:126-137` |
| **C9** | Evidence delete is a `button` labelled `×`, no `aria-label`, and it `DELETE`s immediately with no confirmation and no undo. Evidence is the backbone of the audit. | `SafeguardRow.tsx:200-203,94-105` |
| **C10** | «Завершить оценку» freezes the assessment with no confirmation. | `AssessmentPage.tsx:197-206` |
| **C11** | Any "show everything" path puts 153 rows of live inputs in the DOM. Guidelines require virtualisation past 50 items; nothing is virtualised. | `AssessmentPage.tsx:299` |

## 4. Concept — BIA questionnaire

See [`concepts/bia-questionnaire.html`](concepts/bia-questionnaire.html); callout numbers
below match the numbered markers in that file.

**Shape: a six-step questionnaire with a persistent result rail.** The grid stays
`minmax(0,1fr) 340px`, the rail stays sticky.

1. **Context header.** Title line becomes `Клиент › Система`. Beneath it one meta row:
   template version, assignee, and workflow status as a three-step chain
   Черновик → Отправлен → Проверен, current step filled navy, completed steps
   hairline-ticked. Client context and workflow status stop being breadcrumb trivia.
   *Fixes B10.*
2. **Part stepper**, sticky under the header. Six steps, each showing `filled/required` and
   a terracotta dot when that part has warnings, each labelled with the role that owns it
   («Часть 6 · ИТ-владелец»). Selecting a step writes `?part=N`, so the URL is the place
   you are: deep-linkable, survives reload, back button works. One part renders at a time —
   at most 28 inputs instead of 80. *Fixes B2, part of B10.*
3. **Damage matrix keeps the workbook's 7×4 grid.** Consultants recognise this grid and
   respondents are handed it on paper; I am not inventing a new shape. What changes: the
   `<thead>` sticks inside the card; the row header shows the period's **weight** as muted
   `вес 0.30`, so the respondent can see which rows move the score; the selected level
   echoes at the row end as a chip in its band colour (teal / amber / terracotta /
   burgundy), so a filled matrix is readable without counting columns; the whole `<td>` is
   the hit target. *Fixes B7.*
4. **Level descriptions at the point of choice.** Focusing or hovering a cell shows that
   area-and-level description in the existing `Tooltip` pattern; the full table stays
   behind the same toggle for anyone who wants to read it all. This matters most for the
   operational matrix, which carries 9 per-area descriptions. *Fixes B8.*
5. **Traced result rail.** Each figure gains a trace line to what produced it: criticality →
   the 56 damage picks; MTPD/RTO/RPO → questions 79–80 and the weighting note. Links go to
   `?part=N#q{code}` so they work across parts, `[id^="q"]` gets
   `scroll-margin-top: 96px`, and following a link moves focus to the control rather than
   only scrolling. Issue list groups by part and scrolls in full — no 40-item cliff.
   *Fixes B1, B3.*
6. **Recovery gap panel.** One panel showing «Требуется» (calculated RTO/RPO, navy) against
   «Сейчас» (stated current capability, periwinkle) with the shortfall in terracotta. This
   is the BIA's main finding and it currently has no visual form. It uses the
   required/current/gap series the tokens already define and the `GapDumbbell` component
   already implements for CIS — reuse, not a new chart. *Fixes B9.*
7. **Gates on the one-way doors.** «Отправить» confirms with the list of still-unanswered
   required questions and warnings. «Принять» confirms and names the consequence («опросник
   станет неизменяемым»). Reopen becomes available for `reviewed` to admin and consultant,
   so acceptance is a door and not a wall — the record stays intact either way, because
   reopening is an explicit, logged action. *Fixes B6.*
8. **Field mechanics.** Real `<label htmlFor>` per question; `aria-invalid` plus
   `aria-describedby` tying the validation message to its control; `role="status"
   aria-live="polite"` on the save indicator; severity carried as a field rather than
   sniffed from a leading `⚠`. *Fixes B4, B5, B11.*

## 5. Concept — CIS Controls worksheet

See [`concepts/cis-worksheet.html`](concepts/cis-worksheet.html).

**Shape: one flat, filterable, virtualised worksheet with a control jump-rail and a verdict
rail.** The 18 accordions go away.

1. **Header with the trace in it.** `Клиент › Оценка`. The catalogue version becomes a chip
   linking to the version it is pinned to, reading `CIS v8.1.2 · закреплено` — the word
   carries the immutability guarantee. Assessor and last-change shown.
   «Журнал изменений» opens the assessment-wide append-only log, built from the history
   that is already fetched on load. *Fixes C6, C7.*
2. **Scope, separated from filters.** Target IG leaves the filter toolbar for its own
   «Область оценки» block on the sand surface — the one place sand earns its keep — with a
   live readout («IG1 · 56 мер в объёме, 3 неприменимо») and a confirmation on change that
   names what it does: «меняет знаменатель оценки для всех пользователей». The view
   filters sit below it, visually subordinate, and all of them — IG, status, function,
   search, open row — live in the URL. *Fixes C3, part of C1.*
3. **Flat list, sticky control headers, left jump-rail.** All in-scope safeguards render as
   one list grouped by control; the group header sticks and carries the control number,
   title and implementation chip. An 18-item left rail with per-control chips replaces
   expand-hunting. `content-visibility: auto` per group first; `virtua` if measurement says
   the sticky headers need it. *Fixes C1, C11.*
4. **Row at rest shows what the verdict needs**: `3.10`, title, IG chip, function, verdict,
   owner, due, evidence count, history count — one line wide, two lines narrow. The single
   remaining disclosure holds description, notes, evidence files and row history.
   *Fixes C2, C7.*
5. **Verdict as a labelled segmented control.** Four options is the textbook radio group:
   the current verdict is legible without opening anything, setting one is a single click,
   and a `fieldset`/`legend` gives it the accessible name 153 selects lack today. Colours
   are the existing status bands. *Fixes C8.*
6. **Owner, due and priority stay put.** They remain visible on every verdict, dimmed but
   readable when the verdict is «Внедрено» or «Не применимо». Stored data is never hidden
   by a status change. *Fixes C4.*
7. **«Не применимо» asks why, and the exclusions are listable.** Choosing it prompts for a
   short reason; the KPI tile's «N неприменимо» becomes a link to those rows with their
   reasons. **This one is more than design** — requiring a reason touches the scoring
   contract, so it is flagged for the CTO and SME in §8 rather than decided here. The
   listable-exclusions half is pure interface and can ship either way. *Fixes C5.*
8. **Verdict rail with trace links.** The KPI tiles keep their numbers and gain destinations:
   implementation % → the counted rows, gaps → the remediation plan, NA → the exclusion
   list. `BandBars` by security function moves in beside the worksheet, so the shape of the
   audit is visible while you work rather than only on Analytics.
9. **Evidence handled as evidence.** Delete gets `aria-label="Удалить {filename}"` and an
   undo window instead of an immediate `DELETE`; upload shows progress and the accepted
   types and size. «Завершить оценку» confirms and names the freeze. *Fixes C9, C10.*

## 6. What this proposal does not touch

Stated explicitly, because the task asks for these to be preserved:

- **Scoring rules.** No weight, band, level score, IG scope rule or NA-exclusion
  arithmetic changes. Every figure keeps coming from `scoring.py` / `cis_scoring.py`. The
  redesign shows more of the inputs behind each figure; it computes nothing.
- **Role boundaries.** `canEdit` gating stays exactly where it is: the verdict controls,
  the submit/accept actions and the scope block are gated as today, `readOnly` still
  follows `reviewed` / `completed`, and `respondent` gains no write path. The only
  permission change proposed is making reopen-from-`reviewed` available to the roles that
  can already reopen from `submitted` (B6) — and that is called out for the Tech Lead's
  decision, not assumed.
- **Historical records.** History stays append-only and read-only; the concept only surfaces
  it earlier. The pinned `framework_id` read path (`AssessmentPage.tsx:48-51`) is unchanged;
  the catalogue chip just makes the pin visible. Past results do not move.
- **The palette and the typeface.** No token added, no hue changed, no shadow introduced.
  Any light-token change would need its dark counterpart — none is needed here.

Against the seven enterprise-grade properties, this change touches **traceability (2)** —
which it improves on both screens — and nothing else, with one exception: §5.7's
reason-for-NA would touch **honest scoring (5)**, which is why it is escalated rather than
included.

## 7. Suggested sequencing

**Phase 0 — defects, shippable before any redesign** (small, independent, no new layout):
B1 `scroll-margin-top`, B4/C8 labels, B5 `aria-live`, C9 `aria-label` on evidence delete,
B6/C3/C10 confirmations, and the `flush()` data-loss path in §3.1. I recommend the Tech Lead
split these out — they are repairs, and they should not wait on a redesign review.

**Phase 1 — BIA questionnaire** (§4). First, because every downstream number derives from it,
because its broken anchors are the trace defect the task names, and because its users are
the *client's* staff, where friction costs us credibility outside the building.

**Phase 2 — CIS worksheet** (§5). Higher raw volume, but its users are our own trained
consultants, who absorb the friction today.

**Phase 3 — follow-ups the first two create**: `ClientPage`'s survey and assessment tables
should link to the new deep links rather than bare «Открыть» (`ClientPage.tsx:212`), and
`RemediationPage` rows should link to `?open={safeguard_id}` on the worksheet.

## 8. Open questions for review

1. **Phase 0 split** — do the defects in §7 go out as their own task now, or ride with
   Phase 1? *(Tech Lead)*
2. **Reopen from `reviewed`** (§4.7) — currently impossible in the UI. Make it available to
   admin and consultant as an explicit logged action, or keep acceptance final and route
   corrections elsewhere? *(Tech Lead, possibly CTO)*
3. **Reason required for «Не применимо»** (§5.7) — this changes what the product requires
   before an exclusion counts, which is a scoring-contract question. *(CTO and SME; I have
   not assumed it)*
4. **Mobile.** `styles.css` has breakpoints at 1040/720/520px. Do respondents fill the BIA
   on a phone? The part stepper makes that genuinely workable for the first time, but the
   7×4 damage grid will not fit 520px and needs a stacked per-period variant if the answer
   is yes. I would like a ruling before designing one. *(Tech Lead / CTO)*
5. **Virtualisation library** (§5.3) — `content-visibility: auto` is free and may be
   enough; `virtua` is a new dependency. Preference? *(Tech Lead)*

I have **not** implemented any of this. Review the two concept files and this document,
then route the phases you accept to implementation.
