## Project rules

- Data comes only from the Google Apps Script web app in `src/lib/mitbring-api.ts`, called straight from the browser (POST as `text/plain` JSON, redirects followed). Why: the owner's sheet is the only backend, and `text/plain` avoids the CORS preflight Apps Script cannot answer.
- Lists load client-side with `useQuery` (polling), not in route loaders. Why: the admin key and guest name live in localStorage, and a slow Apps Script call must not block SSR.
- Lists are stale-while-revalidate: the last answer from the sheet is cached in localStorage (`src/lib/storage.ts`) and shown at once, then refreshed. Only real sheet answers are cached, never optimistic state.
- Every change to a list goes through `useListMutation` in `src/components/mitbring/use-list.ts`: it shows the change at once, rolls back on error and reloads once the last pending change is saved. Polling pauses while a change is on its way.
- Never hard-code the admin password; it is typed in, kept in localStorage and checked by the script (`verifyAdmin`, PropertiesService). Why: anything in the bundle or the repository is public.
- Quantity, progress, label, invite-text and optimistic-patch rules live in `src/lib/list-logic.ts` with tests in `src/test/list-logic.test.ts`. Why: one tested place for the rules the owner specified.
- The script's source lives in `apps-script/Code.gs`; the owner pastes it into the Apps Script editor and publishes a new version of the same deployment (the URL stays). Deploy the script before the frontend that needs it. It holds no password.
- PackSplit money is always integer cents. Split, balance, debt-simplification, PayPal and permission rules live in `src/lib/split-logic.ts` (tests in `src/test/split-logic.test.ts`), and `Code.gs` recomputes every split with the same algorithm before saving. Why: the client is never trusted with amounts.
- Guests act only for themselves: an expense only as its payer, a payment only as sender or receiver, a PayPal link only their own. Only the admin enters, changes or deletes them for others, and only the admin assigns or adjusts claims (`updateClaim`). `Code.gs` enforces this; the UI only mirrors it.
- `ListData` changed shape in PackSplit, so its cache keys are `list2_<id>` and `adminLists2`; bump them again whenever the cached shape changes.
- List filters are component state kept in sessionStorage, not URL search params; only `?list=` is in the URL. The same goes for the list/PackSplit view (`packin_view_<id>`) and the PackSplit tab (`packin_split_tab_<id>`). Why: guests re-share the link, and a filtered link would hide items from others.
- The "besorgt" checkbox exists only in the "Meine" tab, on the guest's own claims; elsewhere it is a status badge.
- Dark mode is the `dark` class on `<html>`, set before paint by the inline script in `src/routes/__root.tsx` (stored choice, else system preference) and flipped by `ThemeToggle`. Why: a class set after hydration flashes the wrong theme.
- Deploy: GitHub Actions (`.github/workflows/deploy.yml`) builds with Bun and deploys `.output/server/wrangler.json` to the Cloudflare Worker `packin`. Keep the nitro preset `cloudflare-module` in `vite.config.ts`.
