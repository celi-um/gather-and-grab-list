<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Data comes only from the Google Apps Script web app in `src/lib/mitbring-api.ts`, called straight from the browser (POST as `text/plain` JSON, redirects followed). Why: the owner's sheet is the only backend, and `text/plain` avoids the CORS preflight Apps Script cannot answer.
- Lists load client-side with `useQuery` (polling), not in route loaders. Why: the admin key and guest name live in localStorage, and a slow Apps Script call must not block SSR.
- Never hard-code the admin password; it is typed in, kept in localStorage and checked by the script. Why: anything in the bundle is public.
- Quantity, progress, label and invite-text rules live in `src/lib/list-logic.ts` with tests in `src/test/list-logic.test.ts`. Why: one tested place for the rules the owner specified.
- List filters are component state, not URL search params; only `?list=` is in the URL. Why: guests re-share the link, and a filtered link would hide items from others.
- Dark mode is the `dark` class on `<html>`, set before paint by the inline script in `src/routes/__root.tsx` (stored choice, else system preference) and flipped by `ThemeToggle`. Why: a class set after hydration flashes the wrong theme.
