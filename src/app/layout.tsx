import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "typus — The Agent That Grows With You",
  description: "An intelligent AI agent powered by small language models with human-in-the-loop mediation. Open source, MIT licensed.",
  keywords: ["AI agent", "small language models", "human-in-the-loop", "open source", "typus"],
  openGraph: {
    title: "typus — The Agent That Grows With You",
    description: "An intelligent AI agent powered by small language models with human-in-the-loop mediation.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased overflow-x-hidden`}
      >
        {children}
      </body>
    </html>
  );
}