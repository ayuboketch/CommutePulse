import { NextResponse } from "next/server";

type RequestBody = { origin?: string; destination?: string; mode?: "commuter" | "car" | "motorbike" };
type GoogleRouteResponse = {
  error?: { message?: string };
  routes?: Array<{
    duration?: string;
    staticDuration?: string;
    distanceMeters?: number;
    polyline?: { encodedPolyline?: string };
    transitFare?: { currencyCode?: string; units?: string; nanos?: number };
    travelAdvisory?: { speedReadingIntervals?: Array<{ startPolylinePointIndex?: number; endPolylinePointIndex: number; speed: string }> };
  }>;
};
const NAIROBI = { minLat: -1.55, maxLat: -1.12, minLng: 36.62, maxLng: 37.12 };

function isNairobiAddress(value: string) {
  return /nairobi|kenya/i.test(value);
}

export async function POST(request: Request) {
  let body: RequestBody;
  try {
    body = await request.json() as RequestBody;
  } catch {
    return NextResponse.json({ error: "Send a valid JSON route request." }, { status: 400 });
  }

  const origin = body.origin?.trim();
  const destination = body.destination?.trim();
  if (!origin || !destination || origin.length > 160 || destination.length > 160) {
    return NextResponse.json({ error: "Enter an origin and destination (up to 160 characters each)." }, { status: 400 });
  }
  if (!isNairobiAddress(origin) || !isNairobiAddress(destination)) {
    return NextResponse.json({ error: "For now, both route endpoints must be in Nairobi, Kenya." }, { status: 400 });
  }
  if (body.mode !== "commuter" && body.mode !== "car" && body.mode !== "motorbike") {
    return NextResponse.json({ error: "Choose matatu, car, or motorbike routing." }, { status: 400 });
  }

  const apiKey = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Live routing is not configured. Add GOOGLE_MAPS_SERVER_KEY to .env.local." }, { status: 503 });
  }

  try {
    const fieldMask = "routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.travelAdvisory.speedReadingIntervals";
    const requestGoogleRoute = async (travelMode: "TRANSIT" | "DRIVE" | "TWO_WHEELER") => {
      const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": travelMode === "TRANSIT" ? `${fieldMask},routes.transitFare` : fieldMask,
        },
        body: JSON.stringify({
          origin: { address: origin },
          destination: { address: destination },
          travelMode,
          ...(travelMode === "TRANSIT" ? {} : { routingPreference: "TRAFFIC_AWARE", extraComputations: ["TRAFFIC_ON_POLYLINE"] }),
          polylineQuality: "HIGH_QUALITY",
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      return { response, result: await response.json() as GoogleRouteResponse };
    };

    const travelMode = body.mode === "commuter" ? "TRANSIT" : body.mode === "motorbike" ? "TWO_WHEELER" : "DRIVE";
    let { response, result } = await requestGoogleRoute(travelMode);
    let roadTrafficFallback = false;
    if (body.mode === "commuter" && (!response.ok || !result.routes?.length)) {
      const fallback = await requestGoogleRoute("DRIVE");
      response = fallback.response;
      result = fallback.result;
      roadTrafficFallback = response.ok && Boolean(result.routes?.length);
    }
    if (!response.ok) {
      console.error("Google Routes API request failed:", response.status, result.error?.message);
      return NextResponse.json({ error: response.status === 400 ? "Google rejected this route request. Check that Routes API is enabled and try again." : "Google live routing is temporarily unavailable." }, { status: 502 });
    }

    const route = result.routes?.[0];
    if (!route?.polyline?.encodedPolyline || !route.distanceMeters || !route.duration) {
      return NextResponse.json({ error: "No route was found between those locations." }, { status: 404 });
    }
    return NextResponse.json({
      encodedPolyline: route.polyline.encodedPolyline,
      distanceKm: route.distanceMeters / 1000,
      durationSeconds: Number.parseInt(route.duration, 10),
      typicalDurationSeconds: Number.parseInt(route.staticDuration ?? route.duration, 10),
      transitFareKes: !roadTrafficFallback && route.transitFare?.currencyCode === "KES" ? Number(route.transitFare.units ?? 0) + (route.transitFare.nanos ?? 0) / 1_000_000_000 : undefined,
      roadTrafficFallback,
      trafficIntervals: route.travelAdvisory?.speedReadingIntervals ?? [],
      provider: "Google Routes API",
      updatedAt: new Date().toISOString(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Google Routes API unavailable:", error);
    return NextResponse.json({ error: "Could not reach live routing. Check your connection and try again." }, { status: 502 });
  }
}

// Keep the Nairobi boundary available to clients if coordinate-based route inputs are added later.
export const nairobiRouteBounds = NAIROBI;
