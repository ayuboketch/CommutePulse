import { NextResponse } from "next/server";

type CurrentsArticle = {
  id: string;
  title: string;
  description?: string | null;
  url: string;
  published: string;
  author?: string | null;
  category?: string[];
};
type CurrentsPayload = {
  status?: string;
  news?: CurrentsArticle[];
  message?: string;
  msg?: string;
};

export async function GET() {
  const apiKey = process.env.CURRENTS_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Add CURRENTS_API_KEY to .env.local to enable live Kenya news." }, { status: 503 });

  const url = new URL("https://api.currentsapi.services/v1/latest-news");
  url.searchParams.set("country", "KE");
  url.searchParams.set("language", "en");
  url.searchParams.set("page_size", "10");

  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      next: { revalidate: 900 },
      signal: AbortSignal.timeout(12_000),
    });
    const payload = await response.json() as CurrentsPayload;
    if (!response.ok || payload.status !== "ok") {
      const detail = payload.msg ?? payload.message;
      console.error("Kenya news provider request failed:", response.status, detail);
      if (response.status === 401) return NextResponse.json({ error: "Currents rejected CURRENTS_API_KEY. Check that it is active in your Currents dashboard." }, { status: 502 });
      return NextResponse.json({ error: "The Kenya news feed is temporarily unavailable." }, { status: 502 });
    }

    const articles = (payload.news ?? []).filter((article) => article.title && article.url).map((article) => ({
      id: article.id,
      title: article.title,
      summary: article.description ?? "",
      url: article.url,
      source: article.author ?? "Kenya news",
      publishedAt: article.published,
      categories: article.category ?? [],
    }));
    return NextResponse.json({ articles, fetchedAt: new Date().toISOString(), source: "Currents", total: articles.length }, {
      headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" },
    });
  } catch (error) {
    console.error("Kenya news feed unavailable:", error);
    return NextResponse.json({ error: "Could not reach the Kenya news feed." }, { status: 502 });
  }
}
