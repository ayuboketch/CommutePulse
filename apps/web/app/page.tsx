"use client";

import { useEffect, useMemo, useState } from "react";
import { calculateMultiModalTrip, type ReportType, type RouteHazard, type UserMode } from "@commutepulse/shared";
import { AddressAutocomplete } from "./components/AddressAutocomplete";
import { LiveTrafficMap } from "./components/LiveTrafficMap";

type Tab = "radar" | "schedule" | "news";
type Report = RouteHazard & { label: string; time: string };
type RouteData = { distanceKm: number; durationSeconds: number; typicalDurationSeconds: number; transitFareKes?: number; roadTrafficFallback?: boolean; trafficIntervals: Array<{ speed: string }>; updatedAt: string };
const categories = ["All", "Politics", "Tech", "Transport", "Business", "Sports"] as const;
const seedReports: Report[] = [
  { id: "r1", report_type: "roadworks", severity: 2, label: "Roadworks · Waiyaki Way", time: "8 min ago" },
  { id: "r2", report_type: "boda_shortcut", severity: 1, label: "Shortcut clear · Kangemi", time: "14 min ago" },
  { id: "r3", report_type: "rain_flood", severity: 2, label: "Rain watch · Westlands", time: "22 min ago" },
];
const articles = [
  { category: "Transport", time: "12 min", title: "Western corridor works: what to expect on Waiyaki Way", summary: "A compact commute briefing for the routes moving through Kangemi and Westlands." },
  { category: "Business", time: "34 min", title: "EPRA fuel review: the numbers behind this month’s pump prices", summary: "Fuel prices shape operating costs across Nairobi’s daily transport network." },
  { category: "Tech", time: "1 hr", title: "Digital stage queues are changing how riders plan a trip", summary: "New tools aim to make busy pickup points easier to navigate." },
  { category: "Politics", time: "2 hr", title: "County transport priorities put road safety in focus", summary: "A look at the local decisions that affect the daily journey." },
];
type NewsCard = { category: string; time: string; title: string; summary: string; url?: string; source?: string };
type FuelData = { petrolPrice: number; dieselPrice: number; baselineDieselPrice: number; validFrom: string; validTo: string; source: string; sourceUrl: string };

const fmt = (date: Date) => date.toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit", hour12: false });

export default function Home() {
  const [mode, setMode] = useState<UserMode>("commuter");
  const [tab, setTab] = useState<Tab>("radar");
  const [category, setCategory] = useState<(typeof categories)[number]>("All");
  const [targetTime, setTargetTime] = useState("07:45");
  const [distance] = useState(14.5);
  const [origin, setOrigin] = useState("Kilimani, Nairobi, Kenya");
  const [destination, setDestination] = useState("Westlands, Nairobi, Kenya");
  const [originResolved, setOriginResolved] = useState(true);
  const [destinationResolved, setDestinationResolved] = useState(true);
  const [liveRoute, setLiveRoute] = useState<RouteData | null>(null);
  const [fuelData, setFuelData] = useState<FuelData | null>(null);
  const [liveArticles, setLiveArticles] = useState<NewsCard[] | null>(null);
  const [newsError, setNewsError] = useState("");
  const [newsAttempted, setNewsAttempted] = useState(false);
  const [reports, setReports] = useState(seedReports);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void fetch("/api/fuel").then(async (response) => {
      if (!response.ok) return;
      setFuelData(await response.json() as FuelData);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (tab !== "news" || newsAttempted) return;
    setNewsAttempted(true);
    void fetch("/api/news").then(async (response) => {
      const payload = await response.json() as { articles?: Array<{ title: string; summary: string; url: string; source: string; publishedAt: string; categories: string[] }>; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Live news is not available.");
      setLiveArticles((payload.articles ?? []).map((article) => {
        const tag = article.categories[0]?.toLowerCase() ?? "kenya";
        const cardCategory = tag.includes("polit") ? "Politics" : tag.includes("tech") ? "Tech" : tag.includes("business") ? "Business" : tag.includes("sport") ? "Sports" : tag.includes("transport") ? "Transport" : "Kenya";
        const age = Math.max(0, Math.floor((Date.now() - new Date(article.publishedAt).getTime()) / 60_000));
        return { category: cardCategory, time: age < 60 ? `${age} min` : `${Math.floor(age / 60)} hr`, title: article.title, summary: article.summary, url: article.url, source: article.source };
      }));
    }).catch((error: unknown) => setNewsError(error instanceof Error ? error.message : "Live news is not available."));
  }, [tab, newsAttempted]);
  const metrics = useMemo(() => {
    const [hours = 7, minutes = 45] = targetTime.split(":").map(Number);
    const target = new Date();
    target.setHours(hours, minutes, 0, 0);
    const routeDistance = liveRoute?.distanceKm ?? distance;
    const estimatedMatatuFare = Math.round(35 + routeDistance * 4);
    return calculateMultiModalTrip({ mode, distanceKm: routeDistance, targetArrival: target, baseFareKes: estimatedMatatuFare, liveFareKes: liveRoute?.transitFareKes,
      currentPetrolPrice: fuelData?.petrolPrice ?? 226.96, currentDieselPrice: fuelData?.dieselPrice ?? 227.76, baselineDieselPrice: fuelData?.baselineDieselPrice ?? 216,
      vehicleKmPerLitre: mode === "motorbike" ? 35 : 12, fuelType: "petrol", hazards: reports });
  }, [mode, distance, liveRoute?.distanceKm, liveRoute?.transitFareKes, targetTime, reports, fuelData]);
  const liveTiming = useMemo(() => {
    if (!liveRoute || (mode === "commuter" && liveRoute.roadTrafficFallback)) return null;
    const [hours = 7, minutes = 45] = targetTime.split(":").map(Number);
    const target = new Date(); target.setHours(hours, minutes, 0, 0);
    const duration = Math.ceil(liveRoute.durationSeconds / 60);
    let etd = new Date(target.getTime() - duration * 60_000), eta = target;
    if (etd < new Date()) { etd = new Date(); eta = new Date(etd.getTime() + duration * 60_000); }
    return { etd, eta, duration };
  }, [liveRoute, mode, targetTime]);
  const displayedArticles: NewsCard[] = liveArticles ?? articles;
  const visibleArticles = category === "All" ? displayedArticles : displayedArticles.filter((article) => article.category === category);

  function addReport(type: ReportType) {
    const names: Record<ReportType, string> = { accident: "Accident reported", rain_flood: "Rain / flood reported", roadworks: "Roadworks reported", fare_spike: "Fare change reported", police_check: "Enforcement reported", boda_shortcut: "Shortcut marked clear" };
    const report: Report = { id: crypto.randomUUID(), report_type: type, severity: 2, label: names[type], time: "just now" };
    setReports((current) => [report, ...current]);
    setNotice(`${names[type]} · expires in 60 minutes`);
    window.setTimeout(() => setNotice(""), 3200);
  }

  return <main className="command-center">
    <aside className="control-rail">
      <div className="rail-scroll">
        <header className="brand-row"><div className="brand-mark">CP</div><div><p className="eyebrow">NAIROBI · LIVE CORRIDOR</p><h1>Commute<span>Pulse</span></h1></div><span className="live-dot" aria-label="Demo interface" /></header>
        <nav className="primary-tabs" aria-label="Main navigation">{(["radar", "schedule", "news"] as Tab[]).map((item) => <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{item === "radar" ? "◉ Radar" : item === "schedule" ? "◷ Schedule" : "▤ Briefing"}</button>)}</nav>
        {tab !== "news" && <>
          <section className="mode-section"><div className="section-heading"><span>TRAVEL MODE</span><span className="muted">01 / 03</span></div><div className="mode-switch">{([{ id: "commuter", icon: "▰", name: "Matatu" }, { id: "car", icon: "▱", name: "Car" }, { id: "motorbike", icon: "◢", name: "Boda" }] as const).map((item) => <button key={item.id} className={mode === item.id ? "selected" : ""} onClick={() => setMode(item.id)}><span>{item.icon}</span>{item.name}</button>)}</div></section>
          <section className="route-card"><div className="section-heading"><span>YOUR JOURNEY</span><span className="muted">NAIROBI ONLY</span></div><AddressAutocomplete label="FROM" value={origin} onChange={(value) => { setOrigin(value); setLiveRoute(null); }} onSelect={(value) => { setOrigin(value); setOriginResolved(true); setLiveRoute(null); }} onResolveChange={setOriginResolved}/><AddressAutocomplete label="TO" value={destination} onChange={(value) => { setDestination(value); setLiveRoute(null); }} onSelect={(value) => { setDestination(value); setDestinationResolved(true); setLiveRoute(null); }} onResolveChange={setDestinationResolved}/><div className="route-footer"><span>◉ {liveRoute ? "LIVE GOOGLE ROUTE" : originResolved && destinationResolved ? "CALCULATING LIVE ROUTE" : "SELECT BOTH PLACES"}</span><span>{(liveRoute?.distanceKm ?? distance).toFixed(1)} KM</span></div></section>
          <section className="arrival-card"><div className="section-heading"><span>ARRIVE BY</span><span className="window-tag">{metrics.window.replaceAll("_", " ")}</span></div><label className="time-field"><input aria-label="Target arrival time" type="time" value={targetTime} onChange={(event) => setTargetTime(event.target.value)} /><span>LOCAL TIME · EAT</span></label><div className="metrics-grid"><div><small>LEAVE BY</small><strong className="green">{fmt(liveTiming?.etd ?? metrics.recommendedEtd)}</strong><span>ETD</span></div><div><small>ARRIVAL</small><strong>{fmt(liveTiming?.eta ?? metrics.estimatedEta)}</strong><span>{liveTiming?.duration ?? metrics.durationMinutes} MIN TRIP</span></div><div><small>{mode === "commuter" ? "EST. FARE" : "FUEL COST"}</small><strong className="amber">KES {metrics.estimatedCostKes}</strong><span>ONE WAY</span></div></div><div className="fuel-source">{fuelData ? <><span>EPRA CYCLE · {fuelData.validFrom} TO {fuelData.validTo}</span><a href={fuelData.sourceUrl} target="_blank" rel="noreferrer">PETROL {fuelData.petrolPrice.toFixed(2)} · DIESEL {fuelData.dieselPrice.toFixed(2)} ↗</a></> : <span>FUEL PRICE PREVIEW · EPRA FEED NOT CONNECTED</span>}</div>{metrics.fareAdjustmentBadge && <div className="adjustment">↗ {metrics.fareAdjustmentBadge}</div>}{metrics.shortcutAdvantageMins > 0 && <div className="shortcut-note">↗ Boda lane filter saves about {metrics.shortcutAdvantageMins} min</div>}</section>
          <section className="alerts-section"><div className="section-heading"><span>ROAD PULSE</span><span className="live-label"><i/> {reports.length} REPORTS</span></div>{metrics.activeWarnings.length > 0 && <div className="warning-list">{metrics.activeWarnings.map((warning) => <p key={warning}>! &nbsp;{warning}</p>)}</div>}<div className="report-list">{reports.slice(0, 4).map((report) => <div className="report-row" key={report.id}><span className={`report-icon ${report.report_type}`}>{report.report_type === "roadworks" ? "⚒" : report.report_type === "rain_flood" ? "〰" : report.report_type === "boda_shortcut" ? "↗" : "!"}</span><span><strong>{report.label}</strong><small>{report.time} · expires in 60m</small></span><span className="report-check">●</span></div>)}</div></section>
          {tab === "schedule" && <section className="schedule-card"><div className="section-heading"><span>SAVED COMMUTES</span><button className="text-button" onClick={() => setSaved((value) => !value)}>{saved ? "SAVED ✓" : "+ SAVE THIS"}</button></div><div className="schedule-item"><span className="schedule-icon">☼</span><span><strong>Morning to Westlands</strong><small>WEEKDAYS · ARRIVE 08:00</small></span><span className="muted">›</span></div><div className="schedule-item"><span className="schedule-icon evening">◒</span><span><strong>Evening to Kilimani</strong><small>WEEKDAYS · ARRIVE 18:00</small></span><span className="muted">›</span></div></section>}
        </>}
        {tab === "news" && <section className="news-panel"><div className="section-heading"><span>THE DAILY COMMUTE</span><span className={liveArticles ? "live-label" : "muted"}>{liveArticles ? "LIVE · KENYA" : "KENYA EDITION"}</span></div><h2>What moves<br/>the city.</h2><p className="news-intro">A quick, low-data briefing for the road ahead.</p><div className="category-row">{categories.map((item) => <button className={category === item ? "chosen" : ""} key={item} onClick={() => setCategory(item)}>{item}</button>)}</div>{newsError && <p className="feed-error">{newsError}</p>}<div className="article-list">{visibleArticles.map((article, index) => <article key={`${article.title}-${index}`}><div className="article-meta"><span>{article.category}{article.source ? ` · ${article.source}` : ""}</span><span>{article.time} AGO</span></div><h3>{article.title}</h3><p>{article.summary}</p>{article.url ? <a className="read-link" href={article.url} target="_blank" rel="noreferrer">READ STORY ↗</a> : <span className="read-link">PREVIEW STORY</span>}{index === 0 && <span className="article-number">01</span>}</article>)}</div><p className="demo-note">{liveArticles ? "Currents · Kenya edition · refreshed every 15 minutes." : "Sample headlines · add CURRENTS_API_KEY for the live Kenya news feed."}</p></section>}
      </div>
      <section className="report-composer"><div className="section-heading"><span>SPOT SOMETHING?</span><span className="muted">COMMUNITY RADAR</span></div><div className="report-actions"><button onClick={() => addReport(mode === "commuter" ? "fare_spike" : "accident")}>＋ {mode === "commuter" ? "Fare change" : "Accident"}</button><button onClick={() => addReport(mode === "motorbike" ? "boda_shortcut" : "rain_flood")}>＋ {mode === "motorbike" ? "Clear shortcut" : "Rain / flood"}</button></div>{notice && <p className="toast" role="status">{notice}</p>}</section>
      <footer className="rail-footer"><span>BUILT FOR THE WAY NAIROBI MOVES</span><span>{liveRoute ? "● LIVE ROUTE" : "● PREVIEW ROUTE"}</span></footer>
    </aside>
    <LiveTrafficMap origin={origin} destination={destination} mode={mode} routeReady={originResolved && destinationResolved} onRoute={setLiveRoute} />
  </main>;
}
