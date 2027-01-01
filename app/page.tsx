"use client";
import { useEffect, useState } from "react";

const CATEGORIES = ["electronics","mobile_computer","home_appliance","footwear","clothing_textile","bags_luggage","furniture","bicycle","other"];
const MESSAGES: Record<string, string> = {
  need_location: "Enter your postal code or share your location first.",
  invalid_location: "We couldn't use those coordinates. Please try sharing your location again or use a postal code.",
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
  const [preview, setPreview] = useState("");
  const [note, setNote] = useState("");
  const [postal, setPostal] = useState("");
  const [geo, setGeo] = useState<GeolocationCoordinates | null>(null);
  const [locationState, setLocationState] = useState<"idle" | "requesting" | "success" | "error">("idle");
  const [locationMessage, setLocationMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);

  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function useMyLocation() {
    if (!navigator.geolocation) {
      setLocationState("error");
      setLocationMessage("Location isn't available in this browser. Enter your postal code instead.");
      return;
    }
    setLocationState("requesting");
    setLocationMessage("");
    setGeo(null);
    navigator.geolocation.getCurrentPosition(
      position => {
        setGeo(position.coords);
        setLocationState("success");
        setLocationMessage("Your location is ready. Nearby repairers will be prioritized.");
      },
      error => {
        setLocationState("error");
        if (error.code === error.PERMISSION_DENIED) setLocationMessage("Location permission was denied. Enter your postal code to continue.");
        else if (error.code === error.TIMEOUT) setLocationMessage("Finding your location took too long. Try again or enter your postal code.");
        else setLocationMessage("We couldn't determine your location. Try again or enter your postal code.");
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000 },
    );
  }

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
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Fix Anything home"><span className="brand-mark">f.</span> fixanything</a>
        <span className="topbar-note"><span className="status-dot" /> Repair, not replace</span>
      </header>

      <section className="hero" id="top">
        <div className="hero-copy">
          <span className="eyebrow"><span className="sparkle">✳</span> YOUR LOCAL REPAIR FINDER</span>
          <h1>Give broken<br />things <span>another go.</span></h1>
          <p>Show us what's wrong. We'll help you find a repair pro nearby — and the right next step.</p>
          <div className="trust-row"><span>01 <b>Snap a photo</b></span><i /> <span>02 <b>Get matched</b></span><i /> <span>03 <b>Make it last</b></span></div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-sun" /><div className="art-ring ring-one" /><div className="art-ring ring-two" />
          <div className="art-card"><span className="art-screw">✳</span><span className="art-label">MADE TO<br />BE FIXED</span><span className="art-screw lower">✳</span></div>
          <span className="art-star star-one">✳</span><span className="art-star star-two">✦</span>
        </div>
      </section>

      <section className="finder-card" aria-labelledby="finder-title">
        <div className="card-heading">
          <div><span className="step-label">LET'S GET STARTED</span><h2 id="finder-title">What needs fixing?</h2></div>
          <span className="step-count">1 <span>/ 2</span></span>
        </div>

        <label className={`upload-zone${preview ? " has-preview" : ""}`} htmlFor="photo-upload">
          {preview ? <>
            <img className="image-preview" src={preview} alt="Preview of the item you selected" />
            <span className="preview-caption"><span className="preview-check">✓</span> Photo ready <span className="change-photo">Choose a different photo</span></span>
          </> : <>
            <span className="upload-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><path d="M16 21V7m0 0-5.5 5.5M16 7l5.5 5.5M7 20v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
            <span className="upload-title">Drop a photo here, or <b>browse</b></span>
            <span className="upload-hint">JPG, PNG or WebP · max 4 MB</span>
          </>}
          <input id="photo-upload" type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] ?? null)} />
        </label>

        <div className="field-grid">
          <label className="field-label">A little more detail <span>OPTIONAL</span>
            <input className="text-input" value={note} maxLength={300} placeholder="e.g. The zip is stuck halfway" onChange={e => setNote(e.target.value)} />
          </label>
          <label className="field-label">Your area <span>POSTAL CODE</span>
            <input className="text-input" value={postal} maxLength={12} inputMode="numeric" autoComplete="postal-code" placeholder="Enter postal code" onChange={e => setPostal(e.target.value)} />
          </label>
        </div>

        <div className={`location-box location-${locationState}`}>
          <button className="location-button" type="button" onClick={useMyLocation} disabled={locationState === "requesting"}>
            <span className="pin-icon" aria-hidden="true">{locationState === "requesting" ? <span className="spinner" /> : "⌖"}</span>
            <span>{locationState === "requesting" ? "Finding your location…" : locationState === "success" ? "Location added" : "Use my current location"}</span>
            {locationState === "success" && <span className="location-check">✓</span>}
          </button>
          <p role={locationState === "error" ? "alert" : undefined} aria-live="polite">
            {locationMessage || (geo ? "We'll use your approximate location to find nearby repairers." : "Location is optional if you enter a postal code above.")}
          </p>
        </div>

        <button className="submit-button" disabled={!file || busy || (!postal.trim() && !geo)} onClick={() => send()}>
          {busy ? <><span className="spinner light" /> Checking your photo…</> : <>Find a repairer <span aria-hidden="true">→</span></>}
        </button>
        <p className="privacy-note"><span aria-hidden="true">⌑</span> Photos are processed by Google's AI and stored privately. Please avoid faces or personal documents.</p>
      </section>

      <section className="results" aria-live="polite">
        {d && <section className="result-panel diagnosis-panel"><span className="result-kicker">WHAT WE FOUND</span><h2>{d.item_name}</h2><p>{d.issue_description}</p>
          {d.safety_warning && <p className="warn">{d.safety_warning}</p>}</section>}
        {res && res.status !== "matched" && <p className="response-message">{MESSAGES[res.status] ?? "Something went wrong. Try again."}</p>}
        {["unsure", "ai_unavailable"].includes(res?.status) &&
          <label className="field-label category-label">Choose the closest category
            <select defaultValue="" onChange={e => send(e.target.value)} aria-label="Choose a repair category">
              <option value="" disabled>Choose a category</option>
              {CATEGORIES.map(c => <option key={c} value={c}>{c.replaceAll("_", " ")}</option>)}
            </select>
          </label>}

        {res?.technicians?.map((t: any) => (
          <article className="technician-card" key={t.id}>
            <span className="result-kicker">REPAIRER NEAR YOU</span><h2>{t.shop_name}</h2>
            <p className="shop-address">{t.address}{t.distance_km != null && <span className="distance">{t.distance_km.toFixed(1)} km away</span>}</p>
            <p className="specialties">{t.specialties.join(" · ")}</p>
            <details><summary>Opening hours</summary><dl>{DAYS.map(day => <div key={day}><dt>{day}</dt>
              <dd>{t.working_hours[day]?.map((s: string[]) => s.join("–")).join(", ") || "Closed"}</dd></div>)}</dl></details>
            <a className="call" href={`tel:${t.phone}`}>Call {t.phone} <span aria-hidden="true">↗</span></a>
          </article>
        ))}

        {g && <section className="result-panel guide-panel">
          <span className="result-kicker">NO MATCH NEARBY</span><h2>Try it yourself</h2>
          <p>{g.difficulty}, about {g.estimated_minutes} minutes. {!res.reviewed && "AI-written and not yet checked by a person."}</p>
          {g.safety_warnings.map((w: string) => <p className="warn" key={w}>{w}</p>)}
          <p><b>Tools:</b> {g.tools_required.join(", ")}</p>
          <ol>{g.diy_fallback_steps.map((s: any) => <li key={s.title}><b>{s.title}.</b> {s.instruction} <em>Stop if: {s.stop_if}</em></li>)}</ol>
        </section>}
      </section>

      <footer className="page-footer"><span>Keep good things going.</span><span>Fix Anything <b>© 2026</b></span></footer>
    </main>
  );
}
