import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CommutePulse — Nairobi Corridor Intelligence",
  description: "Plan your Nairobi commute with route timing, fare estimates, and community road reports.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
