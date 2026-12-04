import {
  ACCOUNT_EXPORT_MAX_BYTES,
  ACCOUNT_EXPORT_TIMEOUT_MS,
  AccountExportLimitError,
  accountExportSize,
  buildAccountExport,
} from "@/lib/account-export";
import { privacyEmail } from "@/lib/public-operator";
import { createClient } from "@/lib/supabase/server";

const privateHeaders = { "Cache-Control": "private, no-store" };

function errorResponse(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: privateHeaders });
}

function isMissingOrInvalidSession(error: {
  name?: string | undefined;
  status?: number | undefined;
  message?: string | undefined;
}) {
  return (
    error.name === "AuthSessionMissingError" ||
    error.status === 401 ||
    error.status === 403 ||
    error.message?.toLowerCase().includes("invalid jwt") === true
  );
}

export async function GET() {
  let supabase: Awaited<ReturnType<typeof createClient>>;
  let userResult: Awaited<ReturnType<Awaited<ReturnType<typeof createClient>>["auth"]["getUser"]>>;
  try {
    supabase = await createClient();
    userResult = await supabase.auth.getUser();
  } catch {
    return errorResponse(503, "The account export is temporarily unavailable.");
  }

  if (userResult.error) {
    return isMissingOrInvalidSession(userResult.error)
      ? errorResponse(401, "Sign in to download your data.")
      : errorResponse(503, "The account export is temporarily unavailable.");
  }
  if (!userResult.data.user) {
    return errorResponse(401, "Sign in to download your data.");
  }

  try {
    const startedAt = performance.now();
    const payload = await buildAccountExport(supabase, userResult.data.user);
    const body = JSON.stringify(payload);
    if (
      accountExportSize(body) > ACCOUNT_EXPORT_MAX_BYTES ||
      performance.now() - startedAt > ACCOUNT_EXPORT_TIMEOUT_MS
    ) {
      throw new AccountExportLimitError("Account export is too large.");
    }
    const date = payload.exported_at.slice(0, 10);
    return new Response(body, {
      status: 200,
      headers: {
        ...privateHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="poimio-data-${date}.json"`,
      },
    });
  } catch (error) {
    if (error instanceof AccountExportLimitError) {
      return errorResponse(
        413,
        `This export is too large to download. Request it by email at ${privacyEmail}.`,
      );
    }
    return errorResponse(500, "The account export could not be completed.");
  }
}
