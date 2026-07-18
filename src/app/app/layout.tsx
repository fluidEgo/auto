import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "typus — Pipeline Dashboard",
  description: "Multi-Agent AI Pipeline with Human-in-the-Loop mediation.",
};

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="dark">
      {children}
    </div>
  );
}
