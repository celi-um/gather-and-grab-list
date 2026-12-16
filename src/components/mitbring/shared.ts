import { ApiError } from "@/lib/mitbring-api";

export const fieldClass = "h-12 rounded-xl bg-card text-base md:text-base";

/** The script's own message when it sent one, otherwise a connection hint. */
export const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : "Keine Verbindung. Bitte versuch es noch einmal.";
