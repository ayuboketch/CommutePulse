"use client";

import { useEffect, useRef, useState } from "react";

type TrafficSpeed = "NORMAL" | "SLOW" | "TRAFFIC_JAM" | string;
type TrafficInterval = { startPolylinePointIndex?: number; endPolylinePointIndex: number; speed: TrafficSpeed };
type LiveRoute = {
  encodedPolyline: string;
  distanceKm: number;
  durationSeconds: number;
  typicalDurationSeconds: number;
  trafficIntervals: TrafficInterval[];
  updatedAt: string;
  provider?: string;
};
type RouteSummary = Pick<LiveRoute, "distanceKm" | "durationSeconds" | "typicalDurationSeconds" | "trafficIntervals" | "updatedAt">;
type Props = { origin: string; destination: string; mode: "commuter" | "car" | "motorbike"; onRoute: (route: RouteSummary | null) => void };

type LatLng = { lat: number; lng: number };
type GoogleMap = { fitBounds: (bounds: unknown, padding?: number) => void; setCenter: (center: LatLng) => void; setZoom: (zoom: number) => void };
type GooglePolyline = { setMap: (map: GoogleMap | null) => void };
type GoogleMapsApi = {
  maps: {
    importLibrary: (name: "maps") => Promise<{
      Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMap;
      Polyline: new (options: Record<string, unknown>) => GooglePolyline;
      TrafficLayer: new () => { setMap: (map: GoogleMap | null) => void };
      LatLngBounds: new () => { extend: (point: LatLng) => void };
    }>;
  };
};
declare global { interface Window { google?: GoogleMapsApi } }

const colorForSpeed = (speed: TrafficSpeed) => speed === "TRAFFIC_JAM" ? "#ff5148" : speed === "SLOW" ? "#ffb800" : "#00d084";

function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0, latitude = 0, longitude = 0;
  while (index < encoded.length) {
    let result = 0, shift = 0, byte: number;
    do { byte = encoded.charCodeAt(index++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20 && index < encoded.length);
    latitude += (result & 1) ? ~(result >> 1) : result >> 1;
    result = 0; shift = 0;
    do { byte = encoded.charCodeAt(index++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20 && index < encoded.length);
    longitude += (result & 1) ? ~(result >> 1) : result >> 1;
    points.push({ lat: latitude / 1e5, lng: longitude / 1e5 });
  }
  return points;
}

function loadGoogleMaps(apiKey: string): Promise<void> {
  if (window.google?.maps) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-commutepulse-maps]");
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Google Maps failed to load.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.dataset.commutepulseMaps = "true";
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&loading=async`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google Maps failed to load. Check the browser key and API restrictions."));
    document.head.append(script);
  });
}

export function LiveTrafficMap({ origin, destination, mode, onRoute }: Props) {
  const mapElement = useRef<HTMLDivElement>(null);
  const map = useRef<GoogleMap | null>(null);
  const routeLines = useRef<GooglePolyline[]>([]);
  const [route, setRoute] = useState<LiveRoute | null>(null);
  const [mapError, setMapError] = useState("");
  const [routeError, setRouteError] = useState("");
  const [loading, setLoading] = useState(false);
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  useEffect(() => {
    if (!apiKey || !mapElement.current) return;
    let cancelled = false;
    void loadGoogleMaps(apiKey).then(async () => {
      if (cancelled || !mapElement.current || !window.google) return;
      const library = await window.google.maps.importLibrary("maps");
      if (cancelled || !mapElement.current) return;
      map.current = new library.Map(mapElement.current, {
        center: { lat: -1.2864, lng: 36.8172 }, zoom: 12,
        mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
        clickableIcons: false, gestureHandling: "greedy",
        styles: [
          { elementType: "geometry", stylers: [{ color: "#171d20" }] },
          { elementType: "labels.text.fill", stylers: [{ color: "#929f9d" }] },
          { elementType: "labels.text.stroke", stylers: [{ color: "#171d20" }] },
          { featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] },
          { featureType: "road", elementType: "geometry", stylers: [{ color: "#3a4444" }] },
          { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#242d2e" }] },
          { featureType: "water", elementType: "geometry", stylers: [{ color: "#10272b" }] },
          { featureType: "transit", stylers: [{ visibility: "simplified" }] },
        ],
      });
      new library.TrafficLayer().setMap(map.current);
    }).catch((error: unknown) => setMapError(error instanceof Error ? error.message : "Google Maps could not load."));
    return () => { cancelled = true; };
  }, [apiKey]);

  useEffect(() => {
    if (!map.current || !route || !window.google) return;
    let cancelled = false;
    void window.google.maps.importLibrary("maps").then((library) => {
      if (cancelled || !map.current) return;
      routeLines.current.forEach((line) => line.setMap(null));
      routeLines.current = [];
      const points = decodePolyline(route.encodedPolyline);
      if (!points.length) return;
      const bounds = new library.LatLngBounds();
      points.forEach((point) => bounds.extend(point));
      map.current.fitBounds(bounds, 64);
      const intervals = route.trafficIntervals;
      if (!intervals.length) {
        routeLines.current.push(new library.Polyline({ map: map.current, path: points, strokeColor: "#ffb800", strokeOpacity: 0.95, strokeWeight: 5 }));
        return;
      }
      intervals.forEach((interval) => {
        const segment = points.slice(interval.startPolylinePointIndex ?? 0, interval.endPolylinePointIndex + 1);
        if (segment.length < 2) return;
        routeLines.current.push(new library.Polyline({ map: map.current, path: segment, strokeColor: colorForSpeed(interval.speed), strokeOpacity: 0.96, strokeWeight: 6 }));
      });
    });
    return () => { cancelled = true; };
  }, [route]);

  useEffect(() => {
    setRoute(null);
    onRoute(null);
    setRouteError("");
  }, [mode, origin, destination, onRoute]);

  async function refreshRoute() {
    if (mode === "commuter") {
      setRouteError("Choose Car or Boda for traffic-aware vehicle routing. Matatu routing needs transit schedule data.");
      return;
    }
    setLoading(true);
    setRouteError("");
    try {
      const response = await fetch("/api/route", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ origin, destination, mode }) });
      const result = await response.json() as LiveRoute & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Live route request failed.");
      setRoute(result);
      onRoute({ distanceKm: result.distanceKm, durationSeconds: result.durationSeconds, typicalDurationSeconds: result.typicalDurationSeconds, trafficIntervals: result.trafficIntervals, updatedAt: result.updatedAt });
    } catch (error) {
      setRouteError(error instanceof Error ? error.message : "Could not load live route.");
    } finally {
      setLoading(false);
    }
  }

  const jamCount = route?.trafficIntervals.filter((interval) => interval.speed === "TRAFFIC_JAM").length ?? 0;
  const slowCount = route?.trafficIntervals.filter((interval) => interval.speed === "SLOW").length ?? 0;
  const trafficMinutes = route ? Math.max(0, Math.round((route.durationSeconds - route.typicalDurationSeconds) / 60)) : 0;

  return <section className="map-panel" aria-label="Live Nairobi traffic map">
    <div className="map-topline"><div><span className="map-kicker">GOOGLE MAPS · LIVE TRAFFIC</span><h2>{route ? `${route.distanceKm.toFixed(1)} km · ${Math.ceil(route.durationSeconds / 60)} min` : "Nairobi traffic radar"}</h2></div><button className="live-route-button" onClick={() => void refreshRoute()} disabled={loading || !apiKey}>{loading ? "CHECKING TRAFFIC…" : route ? "↻ REFRESH ROUTE" : "↗ FIND LIVE ROUTE"}</button></div>
    <div className="map-address-bar"><span>FROM</span><input aria-label="Route origin" value={origin} readOnly/><span>TO</span><input aria-label="Route destination" value={destination} readOnly/><span className="map-mode">{mode === "motorbike" ? "TWO-WHEELER" : mode === "car" ? "DRIVING" : "MATATU"}</span></div>
    <div className="map-canvas live-map-canvas"><div className="google-map" ref={mapElement}/>{!apiKey && <div className="map-overlay"><strong>Google Maps key needed</strong><span>Add the browser and server keys in <code>.env.local</code> to load the road map, traffic layer, and routes.</span></div>}{mapError && <div className="map-overlay error"><strong>Map could not load</strong><span>{mapError}</span></div>}{routeError && <div className="map-toast" role="status">{routeError}</div>}{route && <div className="traffic-summary"><span className="summary-live"><i/> LIVE TRAFFIC</span><span className="summary-jam">{jamCount} JAM</span><span className="summary-slow">{slowCount} SLOW</span><span>{trafficMinutes > 0 ? `+${trafficMinutes} MIN VS TYPICAL` : "NEAR TYPICAL FLOW"}</span></div>}<div className="map-legend live-legend"><span><i className="legend-clear"/> NORMAL</span><span><i className="legend-slow"/> SLOW</span><span><i className="legend-jam"/> HEAVY / JAM</span></div><div className="map-attribution">Google Maps · traffic availability varies by area</div></div>
    <div className="map-bottom"><div className="map-tip"><span className="tip-icon">✳</span><span><strong>{route ? `${route.provider ?? "GOOGLE ROUTES"} · UPDATED ${new Date(route.updatedAt).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" })}` : "LIVE ROUTE PLANNING"}</strong><small>{route ? mode === "commuter" ? "Transit duration where Google has schedule data. Confirm local matatu service before traveling." : mode === "motorbike" ? "Motorcycle routing is beta; confirm the route and conditions before riding." : "Traffic-aware ETA compares current travel time with typical conditions." : "Set Nairobi addresses in Journey, then find a live route for Matatu, Car, or Boda."}</small></span></div><div className="map-scale">{route ? `${(route.distanceKm).toFixed(1)} KM` : "NAIROBI"}<i/></div></div>
  </section>;
}
