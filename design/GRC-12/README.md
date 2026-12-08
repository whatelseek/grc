# GRC-12 — design artifacts

Proposal only. **Nothing under `frontend/src` is changed on this branch.**

| File | What it is |
| --- | --- |
| [`proposal.md`](proposal.md) | Proposed scope, rationale, friction inventory with `file:line` evidence, per-screen concept notes, what is preserved, sequencing, open questions |
| [`concepts/bia-questionnaire.html`](concepts/bia-questionnaire.html) | Annotated concept — BIA/AIA questionnaire (`/surveys/:id`) |
| [`concepts/cis-worksheet.html`](concepts/cis-worksheet.html) | Annotated concept — CIS Controls audit worksheet (`/assessments/:id`) |
| [`concepts/concept.css`](concepts/concept.css) | Tokens copied verbatim from `frontend/src/styles.css`, plus annotation scaffolding |

Open either HTML file directly in a browser — no build step. Each has a light/dark toggle in
the top right, because a light change needs a matching dark token. Numbered markers in the
concepts match the numbered items in `proposal.md` §4 (BIA) and §5 (CIS).

Reviewed baseline: `claude/confident-hypatia-tjsqqv` @ `6530b63`.
