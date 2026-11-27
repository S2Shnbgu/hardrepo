"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Cpu,
  ExternalLink,
  LogOut,
  Plus,
  Search,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { HardwareSite } from "@/types/hardware";

interface Props {
  initialSites: HardwareSite[];
  userId: string;
  userEmail: string;
}

export default function DirectoryClient({
  initialSites,
  userId,
  userEmail,
}: Props) {
  const router = useRouter();
  const [sites, setSites] = useState<HardwareSite[]>(initialSites);
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [showAddModal, setShowAddModal] = useState(false);

  // Add-site form state
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState("FPGA");
  const [tagsText, setTagsText] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const site of sites) {
      const cat = site.category || "Uncategorized";
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return [
      { name: "All", count: sites.length },
      ...Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({ name, count })),
    ];
  }, [sites]);

  const filteredSites = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sites.filter((site) => {
      if (selectedCategory !== "All" && site.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        site.title,
        site.url,
        site.category,
        ...(site.tags ?? []),
        site.engineering_notes ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [sites, query, selectedCategory]);

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function handleAddSite(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);

    const supabase = createClient();
    const tags = tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const { data, error } = await supabase
      .from("hardware_sites")
      .insert({
        owner_id: userId,
        title: title.trim(),
        url: url.trim(),
        category: category.trim(),
        tags,
        engineering_notes: notes.trim() || null,
      })
      .select()
      .single();

    setSaving(false);
    if (error) {
      setFormError(error.message);
      return;
    }

    if (data) {
      setSites((prev) => [data as HardwareSite, ...prev]);
    }
    setTitle("");
    setUrl("");
    setTagsText("");
    setNotes("");
    setShowAddModal(false);
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">
              Hardware Engineering Directory
            </h1>
            <p className="text-xs text-slate-400">
              {sites.length} protected entries · Signed in as {userEmail}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-sm font-medium text-slate-950 transition hover:bg-sky-400"
          >
            <Plus className="h-4 w-4" />
            Add Site
          </button>
          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-300 transition hover:border-slate-600 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </header>

      {/* Search */}
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search FPGA, RISC-V, KiCad, notes, or URL..."
          className="w-full rounded-xl border border-slate-800 bg-slate-900/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-500"
        />
      </div>

      {/* Category Filter Pills */}
      <div className="mb-6 flex flex-wrap gap-2">
        {categories.map((cat) => {
          const active = selectedCategory === cat.name;
          return (
            <button
              key={cat.name}
              onClick={() => setSelectedCategory(cat.name)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                active
                  ? "bg-sky-500 text-slate-950"
                  : "border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
              }`}
            >
              {cat.name}{" "}
              <span className={active ? "text-slate-900/70" : "text-slate-500"}>
                {cat.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Results count */}
      <p className="mb-4 text-xs text-slate-400">
        Showing {filteredSites.length} of {sites.length} websites
      </p>

      {/* Card Grid */}
      {filteredSites.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 py-16 text-center text-sm text-slate-400">
          No matching hardware sites found.
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredSites.map((site) => (
            <article
              key={site.id}
              className="group flex flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 transition hover:border-slate-700"
            >
              <a
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
                className="relative block aspect-video w-full overflow-hidden bg-slate-950"
              >
                {site.signed_screenshot_url ? (
                  <img
                    src={site.signed_screenshot_url}
                    alt={site.title}
                    loading="lazy"
                    className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-slate-600">
                    Screenshot queued
                  </div>
                )}
              </a>

              <div className="flex flex-1 flex-col p-4">
                <div className="mb-2 flex items-start justify-between gap-2">
                  <a
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-white hover:text-sky-400"
                  >
                    <span>{site.title}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  </a>
                  <span className="shrink-0 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-sky-300">
                    {site.category}
                  </span>
                </div>

                {site.engineering_notes && (
                  <p className="mb-3 line-clamp-3 text-xs leading-relaxed text-slate-400">
                    {site.engineering_notes}
                  </p>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(site.tags ?? []).slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-300"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  {site.http_status !== null && (
                    <span
                      className={`text-[10px] ${
                        site.http_status >= 200 && site.http_status < 400
                          ? "text-emerald-400"
                          : "text-amber-400"
                      }`}
                    >
                      HTTP {site.http_status}
                    </span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Add Site Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">
                Add Hardware Website
              </h2>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddSite} className="space-y-3.5">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Site title (e.g., OpenROAD)"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
              <input
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category (e.g., FPGA, PCB, EDA Tools)"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="Tags, comma-separated (e.g., Verilog, Simulation)"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Your engineering notes..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />

              {formError && (
                <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-lg bg-sky-500 py-2 text-sm font-medium text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save to Vault"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
