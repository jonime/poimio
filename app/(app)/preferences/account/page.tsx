import { DownloadIcon, ExternalLinkIcon } from "lucide-react";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/server";
import { DeleteAccountDialog } from "./delete-account-dialog";

export const instant = true;

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default function AccountPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Account</h1>
        <p className="text-sm text-muted-foreground">
          Manage your Poimio account and personal data.
        </p>
      </div>
      <Suspense
        fallback={
          <div className="flex flex-col gap-4" aria-busy="true">
            <p className="sr-only" role="status">
              Loading account...
            </p>
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        }
      >
        <AccountContent />
      </Suspense>
    </main>
  );
}

async function AccountContent() {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (claimsError || typeof claims?.sub !== "string" || !claims.sub) redirect("/");

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user || userData.user.id !== claims.sub) redirect("/");

  const { data: isAdmin } = await supabase.rpc("is_admin");
  const user = userData.user;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Signed in as</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <dt className="text-sm text-muted-foreground">Email</dt>
              <dd className="font-medium">{user.email ?? "No email available"}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-sm text-muted-foreground">Signed up</dt>
              <dd className="font-medium">
                <time dateTime={user.created_at}>{formatDate(user.created_at)}</time>
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your data</CardTitle>
          <CardDescription>
            Download a JSON copy of the personal data stored for your account.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button render={<a href="/preferences/account/export" download />} nativeButton={false}>
            <DownloadIcon data-icon="inline-start" aria-hidden="true" />
            Download my data
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Delete account</CardTitle>
          <CardDescription>
            This immediately and permanently deletes your account and personal feed data.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {isAdmin === true && (
            <Alert>
              <AlertTitle>Admin access</AlertTitle>
              <AlertDescription>
                You will lose admin access. Another admin can be added with SQL.
              </AlertDescription>
            </Alert>
          )}
          <p className="text-sm text-muted-foreground">
            Deleting Poimio does not revoke the Google sign-in permission. Remove that permission
            separately in your Google account.
          </p>
          <a
            className="inline-flex items-center gap-1 text-sm underline underline-offset-4"
            href="https://myaccount.google.com/connections"
            target="_blank"
            rel="noreferrer noopener"
          >
            Manage Google third-party connections
            <ExternalLinkIcon data-icon="inline-end" aria-hidden="true" />
          </a>
        </CardContent>
        <CardFooter>
          <DeleteAccountDialog />
        </CardFooter>
      </Card>
    </>
  );
}
