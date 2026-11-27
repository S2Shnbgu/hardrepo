import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import sharp from "sharp";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const VIEWPORT = { width: 1440, height: 900 };
const IMAGE_SIZE = { width: 1280, height: 720 };
const addressCache = new Map();

function loadLocalEnv() {
  let contents;

  try {
    contents = readFileSync(resolve(ROOT, ".env.local"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }

  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith("#") || process.env[match[1]]) continue;

    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[match[1]] = value;
  }
}

function parseOptions(args) {
  const options = { all: false, limit: DEFAULT_LIMIT, help: false };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--all") {
      options.all = true;
    } else if (arg === "--limit") {
      const limit = Number(args[index + 1]);
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
        throw new Error(`--limit must be an integer from 1 to ${MAX_LIMIT}`);
      }
      options.limit = limit;
      index += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return options;
}

function ipv4ToNumber(address) {
  return address
    .split(".")
    .reduce((result, part) => ((result << 8) | Number(part)) >>> 0, 0);
}

function isInIpv4Range(address, network, prefix) {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipv4ToNumber(address) & mask) === (ipv4ToNumber(network) & mask);
}

function isPublicIpv4(address) {
  const blockedRanges = [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ];

  return !blockedRanges.some(([network, prefix]) =>
    isInIpv4Range(address, network, prefix)
  );
}

function ipv6ToBigInt(address) {
  if (address.includes("%")) return null;

  let normalized = address.toLowerCase();
  if (normalized.includes(".")) {
    const separator = normalized.lastIndexOf(":");
    const ipv4 = normalized.slice(separator + 1);
    if (isIP(ipv4) !== 4) return null;
    const number = ipv4ToNumber(ipv4);
    normalized =
      normalized.slice(0, separator) +
      `:${(number >>> 16).toString(16)}:${(number & 0xffff).toString(16)}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) {
    return null;
  }

  const groups = [
    ...left,
    ...Array(halves.length === 2 ? missing : 0).fill("0"),
    ...right,
  ];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) {
    return null;
  }

  return groups.reduce((result, group) => (result << 16n) | BigInt(`0x${group}`), 0n);
}

function isPublicIp(address) {
  const version = isIP(address);
  if (version === 4) return isPublicIpv4(address);
  if (version !== 6) return false;

  const value = ipv6ToBigInt(address);
  if (value === null) return false;

  const mappedIpv4Prefix = 0xffffn;
  if (value >> 32n === mappedIpv4Prefix) {
    const mappedIpv4 = Number(value & 0xffffffffn);
    const octets = [
      (mappedIpv4 >>> 24) & 0xff,
      (mappedIpv4 >>> 16) & 0xff,
      (mappedIpv4 >>> 8) & 0xff,
      mappedIpv4 & 0xff,
    ];
    return isPublicIpv4(octets.join("."));
  }

  const isGlobalUnicast = value >> 125n === 1n;
  const isDocumentation = value >> 96n === 0x20010db8n;
  const isSpecialPurpose = value >> 100n === 0x2001001n;
  return isGlobalUnicast && !isDocumentation && !isSpecialPurpose;
}

async function assertPublicHttpUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Site URL is not valid");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error("Only public HTTP(S) URLs without credentials are allowed");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (
    hostname === "localhost" ||
    [".localhost", ".local", ".internal", ".test", ".invalid", ".example"].some(
      (suffix) => hostname.endsWith(suffix)
    )
  ) {
    throw new Error("Local and reserved hostnames are not allowed");
  }

  if (isIP(hostname)) {
    if (!isPublicIp(hostname)) throw new Error("Private or reserved IP addresses are not allowed");
    return;
  }

  let addresses = addressCache.get(hostname);
  if (!addresses) {
    addresses = lookup(hostname, { all: true, verbatim: true });
    addressCache.set(hostname, addresses);
  }

  const records = await addresses;
  if (!records.length || records.some(({ address }) => !isPublicIp(address))) {
    throw new Error("Site host must resolve only to public IP addresses");
  }
}

function getConfiguration() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.NEXT_PUBLIC_SUPABASE_BUCKET || "site-screenshots";

  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required");
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required in .env.local");
  if (!bucket) throw new Error("A Supabase storage bucket name is required");

  return { url, key, bucket };
}

async function captureSite(browser, site) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    serviceWorkers: "block",
  });

  try {
    await context.route("**/*", async (route) => {
      try {
        await assertPublicHttpUrl(route.request().url());
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });

    await context.routeWebSocket("**/*", (webSocketRoute) => webSocketRoute.close());

    const page = await context.newPage();
    const response = await page.goto(site.url, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    await page.waitForTimeout(750);

    const screenshot = await page.screenshot({ type: "png" });
    const image = await sharp(screenshot)
      .resize(IMAGE_SIZE.width, IMAGE_SIZE.height, {
        fit: "cover",
        position: "top",
      })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();

    return { image, httpStatus: response?.status() ?? null };
  } finally {
    await context.close();
  }
}

async function main() {
  loadLocalEnv();
  const options = parseOptions(process.argv.slice(2));

  if (options.help) {
    console.log(
      "Usage: node scripts/screenshot_worker.mjs [--all] [--limit N]\n" +
        `Default: capture up to ${DEFAULT_LIMIT} sites without a screenshot.`
    );
    return;
  }

  const { url, key, bucket } = getConfiguration();
  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let query = supabase
    .from("hardware_sites")
    .select("id, owner_id, url, screenshot_path")
    .order("created_at", { ascending: true })
    .limit(options.limit);

  if (!options.all) query = query.is("screenshot_path", null);

  const { data: sites, error: queryError } = await query;
  if (queryError) throw new Error(`Failed to load hardware_sites: ${queryError.message}`);

  console.log(`Found ${sites.length} site(s) to capture.`);
  if (sites.length === 0) return;

  const browser = await chromium.launch({ headless: true });
  let failures = 0;

  try {
    for (const site of sites) {
      try {
        if (!/^[\w-]+$/.test(site.owner_id) || !/^[\w-]+$/.test(site.id)) {
          throw new Error("Site or owner ID contains unsupported characters");
        }

        const { image, httpStatus } = await captureSite(browser, site);
        const screenshotPath = `${site.owner_id}/${site.id}.jpg`;

        const { error: uploadError } = await supabase.storage
          .from(bucket)
          .upload(screenshotPath, image, {
            contentType: "image/jpeg",
            cacheControl: "300",
            upsert: true,
          });
        if (uploadError) {
          throw new Error(`Failed to upload screenshot: ${uploadError.message}`);
        }

        const { error: updateError } = await supabase
          .from("hardware_sites")
          .update({
            screenshot_path: screenshotPath,
            http_status: httpStatus,
            last_screenshotted_at: new Date().toISOString(),
          })
          .eq("id", site.id)
          .eq("owner_id", site.owner_id);
        if (updateError) {
          throw new Error(`Failed to update hardware_sites: ${updateError.message}`);
        }

        console.log(`[${site.id}] Captured (HTTP ${httpStatus ?? "unknown"}).`);
      } catch (error) {
        failures += 1;
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[${site.id}] Failed: ${message}`);
      }
    }
  } finally {
    await browser.close();
  }

  if (failures > 0) {
    throw new Error(`${failures} of ${sites.length} screenshot(s) failed`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
