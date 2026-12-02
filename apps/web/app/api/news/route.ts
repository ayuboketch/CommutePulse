import { NextResponse } from "next/server";

type NewsDataArticle = {
  article_id: string;
  title: string;
  description?: string | null;
  link: string;
  pubDate: string;
  source_id?: string;
  category?: string[];
};

export async function GET() {
  const apiKey = process.env.NEWSDATA_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Add NEWSDATA_API_KEY to .env.local to enable live Kenya news." }, { status: 503 });
  const url = new URL("https://newsdata.io/api/2/news");
  url.searchParams.set("apikey", apiKey);
  url.searchParams.set("country", "ke");
  url.searchParams.set("language", "en");
  url.searchParams.set("timeframe", "48");
  url.searchParams.set("size", "10");
  try {
    const response = await fetch(url, { next: { revalidate: 900 }, signal: AbortSignal.timeout(12_000) });
    const payload = await response.json() as { status?: string; results?: NewsDataArticle[]; results_count?: number; message?: string };
    if (!response.ok || payload.status === "error") {
      console.error("Kenya news provider request failed:", response.status, payload.message);
      return NextResponse.json({ error: "The Kenya news feed is temporarily unavailable." }, { status: 502 });
    }
    const articles = (payload.results ?? []).filter((article) => article.title && article.link).map((article) => ({
      id: article.article_id,
      title: article.title,
      summary: article.description ?? "",
      url: article.link,
      source: article.source_id ?? "Kenya news",
      publishedAt: article.pubDate,
      categories: article.category ?? [],
    }));
    return NextResponse.json({ articles, fetchedAt: new Date().toISOString(), source: "NewsData.io", total: payload.results_count ?? articles.length }, {
      headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" },
    });
  } catch (error) {
    console.error("Kenya news feed unavailable:", error);
    return NextResponse.json({ error: "Could not reach the Kenya news feed." }, { status: 502 });
  }
}
