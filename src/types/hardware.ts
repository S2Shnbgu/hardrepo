export interface HardwareSite {
  id: string;
  owner_id: string;
  title: string;
  url: string;
  category: string;
  tags: string[];
  engineering_notes: string | null;
  screenshot_path: string | null;
  http_status: number | null;
  last_screenshotted_at: string | null;
  created_at: string;
  signed_screenshot_url?: string | null;
}
