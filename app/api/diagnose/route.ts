import { NextResponse } from "next/server";
import { diagnose, writeGuide, Diagnosis } from "@/lib/ai";
import { db } from "@/lib/db";

export const maxDuration = 60;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const reply = (status: string, extra: object = {}, code = 200) => NextResponse.json({ status, ...extra }, { status: code });

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("image");
  const manual = String(form.get("category") || "");
  const note = String(form.get("note") || "").slice(0, 300);
  const postal = String(form.get("postal") || "").trim().slice(0, 12) || null;
  const latValue = form.get("lat");
  const lngValue = form.get("lng");
  const hasCoordinates = latValue !== null || lngValue !== null;
  const lat = typeof latValue === "string" && latValue.trim() ? Number(latValue) : null;
  const lng = typeof lngValue === "string" && lngValue.trim() ? Number(lngValue) : null;
  if (hasCoordinates && (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng) ||
      lat < -90 || lat > 90 || lng < -180 || lng > 180))
    return reply("invalid_location", {}, 400);
  if (lat === null && !postal) return reply("need_location", {}, 400);

  const supabase = db();
  const matchAt = async (category: string, searchLat: number | null, searchLng: number | null, searchPostal: string | null) => {
    const { data, error } = await supabase.rpc("match_technicians",
      { p_category: category, p_lat: searchLat, p_lng: searchLng, p_postal: searchPostal });
    if (error) throw error;
    return data ?? [];
  };
  const match = async (category: string) => {
    const nearby = await matchAt(category, lat, lng, postal);
    // Shops without stored coordinates cannot appear in a GPS radius query.
    // If GPS finds nothing, retry an exact postal-code match when one was supplied.
    if (nearby.length || lat === null || !postal) return nearby;
    return matchAt(category, null, null, postal);
  };

  // Manual category: the no-AI path for outages and unsure results.
  if (manual) {
    const technicians = await match(manual);
    await supabase.from("scan_logs").insert({ category: manual, postal_code: postal, outcome: "manual",
      match_found: technicians.length > 0, matched_technician_id: technicians[0]?.id ?? null });
    return reply(technicians.length ? "matched" : "no_match", { technicians });
  }

  if (!(file instanceof File) || !TYPES.includes(file.type) || file.size > 4_000_000)
    return reply("bad_image", {}, 400);

  // Global daily cap protects the free quota.
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await supabase.from("scan_logs").select("id", { count: "exact", head: true }).gte("created_at", since);
  if ((count ?? 0) >= Number(process.env.DAILY_SCAN_CAP || 200)) return reply("ai_unavailable", {}, 429);

  const bytes = Buffer.from(await file.arrayBuffer());
  const ai = await diagnose(file.type, bytes.toString("base64"), note);
  if (!ai) return reply("ai_unavailable", {}, 503);
  const d: Diagnosis = ai.data;

  const log = async (outcome: string, technicianId: string | null = null) => {
    const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
    const up = await supabase.storage.from("scans").upload(path, bytes, { contentType: file.type });
    const { error } = await supabase.from("scan_logs").insert({
      image_path: up.error ? null : path, item_name: d.item_name, category: d.category, issue_code: d.issue_code,
      issue_summary: d.issue_description, severity: d.severity, confidence: d.confidence, postal_code: postal,
      outcome, match_found: technicianId !== null, matched_technician_id: technicianId, model: ai.model });
    if (error) console.error(error);
  };

  if (!d.is_repairable_item) { await log("not_an_item"); return reply("not_an_item"); }
  if (d.confidence < 0.55) { await log("unsure"); return reply("unsure", { diagnosis: d }); }

  const technicians = await match(d.category);
  if (technicians.length) {
    await log("matched", technicians[0].id);
    return reply("matched", { diagnosis: d, technicians });
  }

  // Hazards are enforced in code, not left to the guide model.
  if (d.severity === "dangerous" || d.hazards.length) {
    await log("unsafe_no_match");
    return reply("unsafe_no_match", { diagnosis: d });
  }

  const key = { category: d.category, item_key: d.item_key.toLowerCase().slice(0, 60), issue_code: d.issue_code };
  const cacheable = d.issue_code !== "other";
  const cached = cacheable
    ? (await supabase.from("diy_guides").select("guide, reviewed").match(key).maybeSingle()).data : null;
  let guide = cached?.guide;
  if (!guide) {
    const made = await writeGuide(d);
    guide = made?.data;
    if (made && cacheable && made.data.diy_allowed)
      await supabase.from("diy_guides").upsert({ ...key, guide, model: made.model }, { onConflict: "category,item_key,issue_code" });
  }
  await log("no_match");
  return reply("no_match", { diagnosis: d, guide: guide?.diy_allowed ? guide : null, reviewed: cached?.reviewed ?? false });
}
