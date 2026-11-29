# Source material

This folder is where the family's own documents live **on a developer's machine only**.
Everything in it except this file is ignored by git, because the repository that
currently hosts this project is public and these documents are private.

Expected files (names are a convention, not a requirement):

| File | What it is | Standing |
| --- | --- | --- |
| `01-responsibility-agreement.md` | Household Responsibility Agreement, 29 November 2026 (49 areas) | Authoritative for who owns what |
| `02-shared-principles.md` | Shared Principles of Living & Co-Parenting | Draft until both approve |
| `03-workshop-questions.md` | Family Agreement Workshop, 90 topics in seven modules | Draft until both approve |
| `04-meeting-transcript.md` | Meeting transcript and context | Background only; never overrides document 1 |
| `05-product-specification.md` | The product brief | Background |

How the documents reach the app:

* Document 1 is pasted (or chosen as a file) in the app under **Build** or
  **Household → Source documents**. It is parsed by
  `src/domain/parseResponsibilityAgreement.ts` and stored word for word.
* Documents 2 and 3 are converted into a **content pack** (`*.json`, format in
  `src/domain/pack.ts`) and imported in the same place. Keep the pack in this
  folder too; it contains the family's wording.

If `01-responsibility-agreement.md` is present, `npm test` also checks it
against the figures in the brief (49 areas, 26 joint).
