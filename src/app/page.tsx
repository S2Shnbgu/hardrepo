import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import DirectoryClient from "@/components/DirectoryClient";
import type { HardwareSite } from "@/types/hardware";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: rows, error } = await supabase
    .from("hardware_sites")
    .select("*")
    .order("title", { ascending: true });

  if (error) {
    throw new Error(`Failed to load hardware_sites: ${error.message}`);
  }

  const sites: HardwareSite[] = rows ?? [];
  const bucket = process.env.NEXT_PUBLIC_SUPABASE_BUCKET || "site-screenshots";

  // Batch-sign all screenshot paths in one request (expires in 5 minutes)
  const paths = sites
    .map((s) => s.screenshot_path)
    .filter((p): p is string => Boolean(p));

  const signedMap = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signedData } = await supabase.storage
      .from(bucket)
      .createSignedUrls(paths, 300);

    for (const entry of signedData ?? []) {
      if (entry.path && entry.signedUrl) {
        signedMap.set(entry.path, entry.signedUrl);
      }
    }
  }

  const hydratedSites = sites.map((site) => ({
    ...site,
    signed_screenshot_url: site.screenshot_path
      ? signedMap.get(site.screenshot_path) ?? null
      : null,
  }));

  return (
    <DirectoryClient
      initialSites={hydratedSites}
      userId={user.id}
      userEmail={user.email ?? ""}
    />
  );
}
