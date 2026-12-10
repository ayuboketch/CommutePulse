"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadGoogleMapsLibrary, type GoogleMapInstance, type GooglePolylineInstance, type LatLng } from "./googleMaps";

type TrafficSpeed = "NORMAL" | "SLOW" | "TRAFFIC_JAM" | string;
type TrafficInterval = { startPolylinePointIndex?: number; endPolylinePointIndex: number; speed: TrafficSpeed };
type LiveRoute = {
  encodedPolyline: string;
  distanceKm: number;
  durationSeconds: number;
  typicalDurationSeconds: number;
  transitFareKes?: number;
  roadTrafficFallback?: boolean;
  trafficIntervals: TrafficInterval[];
  updatedAt: string;
  provider?: string;
};
type RouteSummary = Pick<LiveRoute, "distanceKm" | "durationSeconds" | "typicalDurationSeconds" | "transitFareKes" | "roadTrafficFallback" | "trafficIntervals" | "updatedAt">;
type Props = { origin: string; destination: string; mode: "commuter" | "car" | "motorbike"; routeReady: boolean; onRoute: (route: RouteSummary | null) => void };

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

export function LiveTrafficMap({ origin, destination, mode, routeReady, onRoute }: Props) {
  const mapElement = useRef<HTMLDivElement>(null);
  const map = useRef<GoogleMapInstance | null>(null);
  const routeLines = useRef<GooglePolylineInstance[]>([]);
  const [route, setRoute] = useState<LiveRoute | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState("");
  const [routeError, setRouteError] = useState("");
  const [loading, setLoading] = useState(false);
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  useEffect(() => {
    if (!apiKey || !mapElement.current) return;
    let cancelled = false;
    setMapError("");
    void loadGoogleMapsLibrary(apiKey).then((mapsApi) => {
      if (cancelled || !mapElement.current) return;
      map.current = new mapsApi.Map(mapElement.current, {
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
      new mapsApi.TrafficLayer().setMap(map.current);
      setMapReady(true);
    }).catch((error: unknown) => setMapError(error instanceof Error ? error.message : "Google Maps could not load."));
    return () => { cancelled = true; map.current = null; setMapReady(false); };
  }, [apiKey]);

  useEffect(() => {
    if (!mapReady || !map.current) return;
    routeLines.current.forEach((line) => line.setMap(null));
    routeLines.current = [];
    if (!route) return;
    void loadGoogleMapsLibrary(apiKey ?? "").then((mapsApi) => {
      if (!map.current) return;
      const points = decodePolyline(route.encodedPolyline);
      if (!points.length) return;
      map.current.setCenter(points[Math.floor(points.length / 2)] ?? points[0]!);
      map.current.setZoom(route.distanceKm > 15 ? 11 : route.distanceKm > 7 ? 12 : 13);
      routeLines.current.push(new mapsApi.Polyline({ map: map.current, path: points, strokeColor: "#f4f6f8", strokeOpacity: 0.92, strokeWeight: 12, zIndex: 1000 }));
      if (!route.trafficIntervals.length) {
        routeLines.current.push(new mapsApi.Polyline({ map: map.current, path: points, strokeColor: "#ffb800", strokeOpacity: 0.98, strokeWeight: 6, zIndex: 1001 }));
        return;
      }
      route.trafficIntervals.forEach((interval) => {
        const segment = points.slice(interval.startPolylinePointIndex ?? 0, interval.endPolylinePointIndex);
        if (segment.length < 2) return;
        routeLines.current.push(new mapsApi.Polyline({ map: map.current, path: segment, strokeColor: colorForSpeed(interval.speed), strokeOpacity: 1, strokeWeight: 6, zIndex: 1001 }));
      });
    }).catch((error: unknown) => setMapError(error instanceof Error ? error.message : "Could not draw the live route."));
  }, [apiKey, mapReady, route]);

  useEffect(() => {
    setRoute(null);
    onRoute(null);
    setRouteError("");
  }, [mode, origin, destination, onRoute]);

  const refreshRoute = useCallback(async () => {
    if (!routeReady) {
      setRouteError("Select an origin and destination from the Nairobi place suggestions first.");
      return;
    }
    setLoading(true);
    setRouteError("");
    try {
      const response = await fetch("/api/route", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ origin, destination, mode }) });
      const result = await response.json() as LiveRoute & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Live route request failed.");
      setRoute(result);
      onRoute({ distanceKm: result.distanceKm, durationSeconds: result.durationSeconds, typicalDurationSeconds: result.typicalDurationSeconds, transitFareKes: result.transitFareKes, roadTrafficFallback: result.roadTrafficFallback, trafficIntervals: result.trafficIntervals, updatedAt: result.updatedAt });
    } catch (error) {
      setRouteError(error instanceof Error ? error.message : "Could not load live route.");
    } finally {
      setLoading(false);
    }
  }, [destination, mode, onRoute, origin, routeReady]);

  useEffect(() => {
    if (!routeReady) return;
    const timer = window.setTimeout(() => { void refreshRoute(); }, 350);
    return () => window.clearTimeout(timer);
  }, [refreshRoute, routeReady]);

  useEffect(() => {
    if (!routeReady) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshRoute();
    }, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [refreshRoute, routeReady]);

  const jamCount = route?.trafficIntervals.filter((interval) => interval.speed === "TRAFFIC_JAM").length ?? 0;
  const slowCount = route?.trafficIntervals.filter((interval) => interval.speed === "SLOW").length ?? 0;
  const trafficMinutes = route ? Math.max(0, Math.round((route.durationSeconds - route.typicalDurationSeconds) / 60)) : 0;

  return <section className="map-panel" aria-label="Live Nairobi traffic map">
    <div className="map-topline"><div><span className="map-kicker">GOOGLE MAPS · LIVE TRAFFIC</span><h2>{route ? `${route.distanceKm.toFixed(1)} km · ${Math.ceil(route.durationSeconds / 60)} min${route.roadTrafficFallback ? " road" : ""}` : mapReady ? "Nairobi traffic radar" : "Loading Nairobi map…"}</h2></div><button className="live-route-button" onClick={() => void refreshRoute()} disabled={loading || !routeReady}>{loading ? "CHECKING TRAFFIC…" : route ? "↻ REFRESH ROUTE" : "↗ FIND LIVE ROUTE"}</button></div>
    <div className="map-address-bar"><span>FROM</span><strong title={origin}>{origin}</strong><span>TO</span><strong title={destination}>{destination}</strong><span className="map-mode">{mode === "motorbike" ? "TWO-WHEELER" : mode === "car" ? "DRIVING" : "MATATU"}</span></div>
    <div className="map-canvas live-map-canvas"><div className="google-map" ref={mapElement}/>{!apiKey && <div className="map-overlay"><strong>Google Maps key needed</strong><span>Add the browser and server keys in <code>.env.local</code> to load the road map, traffic layer, and routes.</span></div>}{mapError && <div className="map-overlay error"><strong>Map could not load</strong><span>{mapError}</span></div>}{routeError && <div className="map-toast" role="status">{routeError}</div>}{route && <div className="traffic-summary"><span className="summary-live"><i/> LIVE TRAFFIC</span><span className="summary-jam">{jamCount} JAM</span><span className="summary-slow">{slowCount} SLOW</span><span>{trafficMinutes > 0 ? `+${trafficMinutes} MIN VS TYPICAL` : "NEAR TYPICAL FLOW"}</span></div>}<div className="map-legend live-legend"><span><i className="legend-clear"/> NORMAL</span><span><i className="legend-slow"/> SLOW</span><span><i className="legend-jam"/> HEAVY / JAM</span></div><div className="map-attribution">Google Maps · traffic availability varies by area</div></div>
    <div className="map-bottom"><div className="map-tip"><span className="tip-icon">✳</span><span><strong>{route ? `${route.roadTrafficFallback ? "GOOGLE ROAD TRAFFIC" : route.provider ?? "GOOGLE ROUTES"} · UPDATED ${new Date(route.updatedAt).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" })}` : "LIVE ROUTE PLANNING"}</strong><small>{route ? route.roadTrafficFallback ? "Google has no transit itinerary here. Road traffic and distance are live; matatu time and fare remain estimates." : mode === "commuter" ? "Transit duration where Google has schedule data. Confirm local matatu service before traveling." : mode === "motorbike" ? "Motorcycle routing is beta; confirm the route and conditions before riding." : "Traffic-aware ETA compares current travel time with typical conditions." : "Choose Nairobi places to load live traffic, route distance, and an ETA."}</small></span></div><div className="map-scale">{route ? `${(route.distanceKm).toFixed(1)} KM` : "NAIROBI"}<i/></div></div>
  </section>;
}
