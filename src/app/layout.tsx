import type { Metadata } from "next";
import { Inter, DM_Serif_Display } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const dmSerif = DM_Serif_Display({
  variable: "--font-serif",
  weight: "400",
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
        className={`${inter.variable} ${dmSerif.variable} antialiased overflow-x-hidden`}
      >
        {children}
      </body>
    </html>
  );
}