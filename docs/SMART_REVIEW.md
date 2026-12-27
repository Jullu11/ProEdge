# ProEdge Smart Review

Smart Review lets a student independently redo previously completed **ProEdge** questions without seeing the original answers, and without changing the original exam score.

## What it does

- **Blind review** hides the original selection, correct-answer markers, explanations, and prior eliminations. The student picks a new answer, optionally records confidence and reasoning, then submits to reveal the key.
- **Standard review** can be toggled on during a session. Original scores stay frozen either way.
- **Filters** include original correctness, flags, guessed/unsure answers, slow items, section, topic, previous review performance, and spaced-repetition due cards.
- **Error log** records categories such as content gap, recall, application, passage interpretation, misreading, calculation, timing, guessing, and overthinking.
- **Spaced repetition** seeds intervals at 1, 3, and 7 days, then adjusts from independent review performance and confidence.
- **Analytics** compare original vs review accuracy, confidence, time, retention, and topic mastery. A topic is mastered only after at least three independent confident correct reviews across more than one session.
- **AI tutor** asks for reasoning first, stays on the current concept, and is limited to authorized ProEdge items plus the student’s own notes.

## Setup

Frontend (from `ProEdge/`):

```bash
npm install
npm run dev
```

Optional API (from `ProEdge/backend/`):

```bash
npm install
npm run init-db
npm run dev
```

Set `VITE_USE_BACKEND_API=true` only when the API is running. Smart Review works from local storage even if the API is off.

Tests:

```bash
npm test
```

## Architecture

Original quiz submits still write the existing diagnostic summary used by the dashboard. Separately, ProEdge stores immutable `PracticeAttempt` records in `localStorage` key `proedge-review-v1`.

Review sessions, confidence, error-log entries, and SRS cards live in that same review store. Submitting a review never rewrites `diagnosticSummary` or the original attempt items.

When the backend is enabled, attempts sync to Postgres tables `practice_attempts`, `practice_attempt_items`, `review_sessions`, `review_item_attempts`, `error_log_entries`, and `srs_cards`. The API accepts only ProEdge question ids (`mini_diagnostic:`, `cars_practice:`, `mini_exam:`).

The tutor uses `POST /api/review/tutor` and the existing Gemini backend key. If the API or model is unavailable, the session falls back to a local tutor that still withholds the key until reveal.

## How to use it

1. Complete the mini diagnostic, CARS practice, or mini exam.
2. Open **Smart Review** in the nav, or use the Smart Review links on results screens.
3. Filter the queue if needed, keep **Blind review** on, and start a session.
4. Answer independently. Add confidence and reasoning if you want the tutor and analytics to distinguish a guess from genuine understanding.
5. Submit to reveal the key, original result, and explanation. Adjust the error category if needed.
6. Check **Review analytics** and the **Error log** for recurring weaknesses and due cards.

## Limitations

- Smart Review covers ProEdge’s built-in question banks only.
- ProEdge does **not** ship a Chrome extension or overlay for the AAMC MCAT Official Prep Hub. AAMC terms prohibit prep products from interacting with or modifying that Hub without a written agreement, and they prohibit copying or AI/LLM modeling of Prep Product content.
- Legacy diagnostic results without item metadata can still be migrated into review, but time, flags, and original confidence will be empty until the quiz is retaken.
- Frontend demo auth is unchanged: local development API calls still use the backend development user when no JWT is sent.
- Topic mastery is intentionally strict. One original correct answer is not enough.
