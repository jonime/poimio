import { getSourceDiscoveryAdminUserId } from "@/lib/source-discovery-access";
import { createClient } from "@/lib/supabase/server";
import { getUsageMetrics } from "@/lib/usage-metrics";

export async function GET() {
  const client = await createClient();
  if (!(await getSourceDiscoveryAdminUserId(client))) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  try {
    const report = await getUsageMetrics(client);
    return Response.json(report, {
      headers: {
        "Content-Disposition": 'attachment; filename="usage-metrics.json"',
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new Response(null, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
