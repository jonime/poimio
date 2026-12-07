import { NextResponse } from "next/server";
import { createClient } from "../../../lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  let destination =
    url.searchParams.get("error_code") === "identity_already_exists"
      ? "/preferences/account?error=link-exists"
      : "/?error=callback";

  if (destination !== "/preferences/account?error=link-exists") {
    const supabase = await createClient();
    let checkExistingTrial = true;
    if (code && !url.searchParams.has("error")) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error?.code === "identity_already_exists")
        destination = "/preferences/account?error=link-exists";
      if (!error) {
        checkExistingTrial = false;
        const { data, error: claimsError } = await supabase.auth.getClaims();
        if (!claimsError && data?.claims?.sub) destination = "/";
      }
    }
    if (checkExistingTrial && destination === "/?error=callback") {
      const { data, error: claimsError } = await supabase.auth.getClaims();
      if (!claimsError && data?.claims?.sub && data.claims.is_anonymous === true) {
        destination = "/preferences/account?error=link-failed";
      }
    }
  }

  const response = NextResponse.redirect(new URL(destination, url.origin));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
