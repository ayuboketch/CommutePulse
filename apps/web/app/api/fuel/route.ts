import { NextResponse } from "next/server";

type PriceRecord = { town: string; super_petrol: number; diesel: number; valid_from: string; valid_to: string };

export async function GET() {
  try {
    const response = await fetch("https://api.fuelkenya.com/v1/prices?town=Nairobi&limit=2", {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Fuel price provider returned ${response.status}.`);
    const records = await response.json() as PriceRecord[];
    const sorted = records.filter((record) => Number.isFinite(record.diesel) && Number.isFinite(record.super_petrol)).sort((a, b) => b.valid_from.localeCompare(a.valid_from));
    const current = sorted[0];
    if (!current) return NextResponse.json({ error: "No Nairobi EPRA prices are available." }, { status: 503 });
    return NextResponse.json({
      town: current.town,
      petrolPrice: current.super_petrol,
      dieselPrice: current.diesel,
      baselineDieselPrice: sorted[1]?.diesel ?? current.diesel,
      validFrom: current.valid_from,
      validTo: current.valid_to,
      source: "EPRA via FuelKenya",
      sourceUrl: "https://www.epra.go.ke/EPRA%20Pump%20Prices",
      fetchedAt: new Date().toISOString(),
    }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
  } catch (error) {
    console.error("Nairobi fuel price feed unavailable:", error);
    return NextResponse.json({ error: "The Nairobi EPRA price feed is temporarily unavailable." }, { status: 502 });
  }
}
