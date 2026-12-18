import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { AdminHome } from "@/components/mitbring/AdminHome";
import { GuestList } from "@/components/mitbring/GuestList";

const searchSchema = z.object({
  list: z.string().optional(),
  // Personal invitation: fills in the guest's name once, then GuestList removes it.
  fuer: z.string().optional(),
});

const description =
  "Gemeinsame Mitbringlisten für Feiern: Jeder trägt ohne Anmeldung ein, was er mitbringt.";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "PackIn – Wer bringt was mit?" },
      { name: "description", content: description },
      { property: "og:title", content: "PackIn – Wer bringt was mit?" },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { list, fuer } = Route.useSearch();
  return list ? (
    <GuestList key={list} listId={list} {...(fuer !== undefined ? { invitedAs: fuer } : {})} />
  ) : (
    <AdminHome />
  );
}
