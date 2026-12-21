# Implementation notes: takeover, phone daily flow

Branch `takeover/phone-daily-flow`, 2026-12-21. Owner-facing summary in Chinese: `docs/takeover.md`.

## Blind-spot pass and defaults

I asked the coordinator three questions before coding and kept going on the defaults:

| Question | Default used |
|---|---|
| Is the AI backend configured (model key in the Supabase functions, reachable analyzer)? | Assume it may not be. The daily loop must work with no login and on-device content; AI stays optional. |
| Safari only, or an installed Home Screen app? | Installed app must work: add password sign-in (email links cannot return to an installed iOS web app). |
| First language? | Japanese, one main language. |

No answer arrived during the task; nothing in the result depends on the answers except the login design, which also works in a browser.

## Decisions and deviations

1. **Review deck = the learner's own words.** `buildDeck` used the sample dictionary's hard-coded "learning"/"mastered" statuses, so a fresh visitor saw "23 cards due" and was quizzed on words never studied (confirmed on the live main build). A dictionary word is now reviewed only if the learner set its status, or it already has a scheduled card (so earlier reviews are never dropped). Custom words keep their old rule. The hard-coded error-card sample is served only to learners who already scheduled it.
2. **One pass per card per day.** ts-fsrs 6 puts a card rated Good into short-term learning, due again after 10 minutes. With a session that ends when the queue is empty, the home page showed everything "due" again for the rest of the day. Cards in short-term learning that were already seen today now wait until tomorrow; they do come back tomorrow, which is what makes "come back tomorrow" true by design rather than only for cards rated "forgot". Scheduling parameters themselves are unchanged.
3. **"Forgot" comes back once in the same run**, with its updated schedule. Before, it was not shown again until the next run.
4. **Review counts as done when the last card is rated**, not when "back to today" is pressed. Study time counts only while the page is visible (`lib/core/activeTime.ts`), so a session left open overnight does not turn into hours. An empty deck shows "nothing due" instead of a 0-card "done" screen that awarded a minute.
5. **Recommendation keeps pointing at the review while cards are still due.** A run serves at most 8 cards; before, once A and B were marked done the home page recommended output practice even with cards left over. With nothing due and reading done, it now recommends output practice instead of an empty review.
6. **Default sessions per day: 1** (goal ring 10/10 after one session). Existing users keep their stored value.
7. **Login: password tab + set password.** iOS Home Screen web apps have their own storage and email links open in Safari. `/login` has "邮件链接 / 密码" tabs (standalone display starts on the password tab with a note), `/me` has "设置密码" via `supabase.auth.updateUser({ password })`. No dashboard change is needed; if the project requires reauthentication before setting a password, the page triggers `supabase.auth.reauthenticate()` and asks for one more click on the emailed link. An email-code login would be nicer but needs the Supabase email template changed by the owner.
8. **`newId()` instead of `crypto.randomUUID()`.** `randomUUID` only exists in secure contexts; on the Tailscale HTTP URL the session crashed at "完成本段" (`crypto.randomUUID is not a function`, found by the walk-through). Fallback to `getRandomValues`.
9. **Install:** 180/192/512 PNG icons plus a maskable 512 (iOS ignores SVG and used a page screenshot), manifest with `id`/`scope`, legacy `apple-mobile-web-app-capable` meta (Next 15 no longer emits it).
10. **Honest copy:** the signed-out learn page says the text will be a sample and, once both samples are read, points to sign-in; `pickText` prefers an unread sample; the output step's "voice input" button actually pasted the sample answer and is now labelled "填入一句示例"; "已生成 N 张纠错卡" claimed something that never happens and was reworded.
11. **No emoji** in UI or text (owner taste): replaced with lucide icons or removed, plus a guard test.
12. **Time zone:** next-intl was pinned to `Asia/Shanghai`; now the device zone. Day keys were already local.
13. **`pnpm serve`** (`scripts/serve.mjs`): dependency-free static server for `out/`, so the phone can open a build from the Mac mini before it is deployed.

Not changed on purpose: FSRS parameters, page layouts, the sample content, the admin page's demo numbers (documented instead).

## Verification (actual output)

- `pnpm install --frozen-lockfile`: lockfile unchanged. With pnpm 12 locally I needed `--config.strict-dep-builds=false` (pnpm 9 in CI is unaffected).
- `pnpm lint`: 0 errors, 4 warnings (all pre-existing in `app/session/page.tsx`).
- `pnpm typecheck`: clean.
- `pnpm test` (vitest): 13 files, 142 tests passed (126 before).
- `pnpm test:functions` (deno 2.9.9 via `npx deno`): 51 passed, 0 failed.
- `python -m pytest services/analyzer` (Python 3.12): 250 passed.
- `python evals/run_readings.py`: ja 0.9989 (>= 0.99), es 1.0000 (>= 0.995), fr 0.9989 (>= 0.97), all PASS.
- `pnpm build`: static export, 22 pages. CI on the PR: green. One run failed in `next/font/google` while fetching Noto Sans JP from Google Fonts (a null CSS match in the loader) and passed on re-run with no change; the font is not touched by this PR, but the Pages deploy depends on that fetch.
- `node tests/e2e/daily-flow.mjs`: WebKit and Chromium, iPhone 13 viewport (390x664), 22 checks passed each, 0 page or console errors. Served over Tailscale at `http://100.109.120.56:3210/` (plain HTTP). Screenshots: `docs/screenshots/` (`summary.txt` has the grades and due dates).
- Login page with Supabase configured: wrong password against the real project shows "邮箱或密码不正确。"; `/me` shows account, set-password (after sign-in) and the install hint. A real sign-in was not possible (no account).

Not verified: real sign-in, cloud sync, AI generation (needs the owner's account and the function secrets), standalone mode on a real iPhone.

## Round 1 (after the Codex review of 08c4669)

The review found that the account flow could lose progress: a password login pasted the cloud copy over the device, a failed write was forgotten and then overwritten on the next launch, and sign-out reset the device. Root cause in one line: the pull replaced local state, and pending writes lived only in memory and were cleared before the push.

**What changed**

1. **Outbox (`lib/sync.ts`, `outbox` in the store).** Every change to a synced slice is recorded per row key in a persisted outbox and only cleared by `acknowledge` after its write succeeded. A key changed again while its write was in flight stays pending. Slices are written independently, so one failing table does not hold the others back. Retries: 5 s, 15 s, 30 s, 60 s, then every 5 min, and immediately on `online`, `pageshow` and coming back to the foreground.
2. **Merge instead of replace (`mergeSnapshot`, `initializeUserSync`).** Same account: only outbox keys are kept over the cloud copy, everything else takes the cloud. Guest data: every local row merges into the account (cards: the later `last_review` wins; activity: per-field max and union of kinds; profile only once the guest actually onboarded). Another account's data is set aside under that account. Whatever the device last kept for an account (a sign-out with unsynced work) is overlaid on top. A safety copy of the guest data and of each owner is kept in `lingloom-owner-snapshots`.
3. **Launch while offline with the account's own data** keeps recording changes; the pull and reconciliation happen when the cloud answers. With guest or someone else's data on the device, the app waits for the cloud before switching.
4. **Unsynced status** on the account card (`N 项更改还没同步，会自动重试`) and under the home header until acknowledged; the toast now tells the truth.
5. **Reauthentication** follows auth-js 2.120: on `reauthentication_needed` call `reauthenticate()` (emailed code), show the code field, then `updateUser({ password, nonce })`. Delivery failures are shown with a resend button; a wrong code gets its own message.
6. **Generation** is keyed to the attempt alone and reads everything else from the store, so session updates from the visible-time clock no longer abort and restart the request.
7. **Midnight**: `useNow()` re-reads the clock at local midnight, on `visibilitychange`, `pageshow`, `focus` and `online`; stats, streaks and the home page derive their date from it. A card is scheduled from the moment it is rated.
8. **Model routing** (`routing.ts`): the configured `LLM_MODEL` is used for either API format and every task; hard-coded vendor lists and per-task overrides are gone. Only budgets stay per task.
9. Nits: the grade buttons show the effective next eligibility (`本轮稍后` for forgot, `明天` for a card that stays in short-term learning, the real interval otherwise); `pickText` offers an unread sample before a reread and labels the reread.

Removed: `lib/loginIntent.ts`, `lib/syncPolicy.ts` (the intent only migrated to a fresh profile; the merge covers every case).

**Verification**

- `pnpm lint` 0 errors / 4 pre-existing warnings; `pnpm typecheck` clean; `pnpm test` 12 files, 154 tests (18 in `tests/unit/sync-outbox.test.ts`: both reviewer blockers, the second-device variants, sign-out with pending work, merge rules, outbox bookkeeping).
- `deno test` 51 passed; `pytest services/analyzer` 250 passed; reading evals pass.
- `tests/e2e/sync-flow.mjs` (new) drives the real UI at iPhone size against `tests/e2e/supabase-double.mjs` (a loopback GoTrue + PostgREST stand-in with scripted failures): 26 checks passed in WebKit and in Chromium, 0 page errors. Scenarios: A guest to a set-up account; B writes fail, page killed, relaunch, then retry; C sign-out with pending work; D second device with older data; E reauthentication code; F generation with two background rounds (1 request); G1 home open over midnight; G2 card shown at 23:59 and rated at 00:05. Screenshots: `docs/screenshots-sync/`.
- `tests/e2e/daily-flow.mjs`: 21 checks passed in WebKit and Chromium on the plain build served at `http://100.109.120.56:3210/`.
- Not verified: the real Supabase project (no account), a physical iPhone.
