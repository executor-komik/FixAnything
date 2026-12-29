"use client";
import { useState } from "react";

const CATEGORIES = ["electronics","mobile_computer","home_appliance","footwear","clothing_textile","bags_luggage","furniture","bicycle","other"];
const MESSAGES: Record<string, string> = {
  need_location: "Enter your postal code or share your location first.",
  bad_image: "Choose a JPG, PNG or WebP photo.",
  ai_unavailable: "Photo diagnosis is busy. Pick a category below to find a shop.",
  not_an_item: "We couldn't see a repairable item. Try a closer photo.",
  unsure: "We're not sure what's wrong. Pick a category, or retake the photo.",
  no_match: "No local repairer is registered for this issue yet.",
  unsafe_no_match: "No local repairer is registered for this issue yet. It isn't safe to fix yourself, so please take it to a qualified technician.",
};
const DAYS = ["mon","tue","wed","thu","fri","sat","sun"];

// Downscaling saves quota and upload time, and drops photo metadata such as GPS.
async function shrink(file: File) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = img.width * scale; canvas.height = img.height * scale;
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob>((ok, no) => canvas.toBlob(b => (b ? ok(b) : no()), "image/jpeg", 0.8));
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [postal, setPostal] = useState("");
  const [geo, setGeo] = useState<GeolocationCoordinates | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);

  async function send(category?: string) {
    setBusy(true); setRes(null);
    try {
      const body = new FormData();
      if (category) body.set("category", category);
      else if (file) body.set("image", await shrink(file), "scan.jpg");
      body.set("note", note); body.set("postal", postal);
      if (geo) { body.set("lat", String(geo.latitude)); body.set("lng", String(geo.longitude)); }
      const r = await fetch("/api/diagnose", { method: "POST", body });
      setRes(await r.json());
    } catch { setRes({ status: "error" }); }
    setBusy(false);
  }

  const d = res?.diagnosis, g = res?.guide;
  return (
    <main>
      <h1>Fix Anything</h1>
      <p>Photograph what's broken. We'll find someone nearby to call.</p>

      <label>Photo<input type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
      <label>What happened? (optional)<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
      <label>Postal code<input value={postal} inputMode="numeric" onChange={e => setPostal(e.target.value)} /></label>
      <button className="quiet" onClick={() => navigator.geolocation.getCurrentPosition(p => setGeo(p.coords))}>
        {geo ? "Location added" : "Use my location"}
      </button>
      <button disabled={!file || busy} onClick={() => send()}>{busy ? "Checking…" : "Find a repair"}</button>
      <small>Photos are processed by Google's AI and stored privately. Don't include faces or documents.</small>

      <div aria-live="polite">
        {d && <section><h2>{d.item_name}</h2><p>{d.issue_description}</p>
          {d.safety_warning && <p className="warn">{d.safety_warning}</p>}</section>}
        {res && res.status !== "matched" && <p>{MESSAGES[res.status] ?? "Something went wrong. Try again."}</p>}
        {["unsure", "ai_unavailable"].includes(res?.status) &&
          <select defaultValue="" onChange={e => send(e.target.value)} aria-label="Category">
            <option value="" disabled>Choose a category</option>
            {CATEGORIES.map(c => <option key={c} value={c}>{c.replace("_", " ")}</option>)}
          </select>}

        {res?.technicians?.map((t: any) => (
          <article key={t.id}>
            <h2>{t.shop_name}</h2>
            <p>{t.address}{t.distance_km != null && ` (${t.distance_km.toFixed(1)} km)`}</p>
            <p>{t.specialties.join(", ")}</p>
            <dl>{DAYS.map(day => <div key={day}><dt>{day}</dt>
              <dd>{t.working_hours[day]?.map((s: string[]) => s.join("–")).join(", ") || "Closed"}</dd></div>)}</dl>
            <a className="call" href={`tel:${t.phone}`}>Call {t.phone}</a>
          </article>
        ))}

        {g && <section>
          <h2>Try it yourself</h2>
          <p>{g.difficulty}, about {g.estimated_minutes} minutes. {!res.reviewed && "AI-written and not yet checked by a person."}</p>
          {g.safety_warnings.map((w: string) => <p className="warn" key={w}>{w}</p>)}
          <p><b>Tools:</b> {g.tools_required.join(", ")}</p>
          <ol>{g.diy_fallback_steps.map((s: any) => <li key={s.title}><b>{s.title}.</b> {s.instruction} <em>Stop if: {s.stop_if}</em></li>)}</ol>
        </section>}
      </div>
    </main>
  );
}
