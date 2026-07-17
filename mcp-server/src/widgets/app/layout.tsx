"use client";

import React, { ErrorInfo } from "react";
import { WidgetLayout, useTheme, useWidgetSDK } from "@nitrostack/widgets";

// 1. Error Boundary tailored for the Widget Context
class WidgetErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("NitroStack Widget layout error caught:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[200px] p-6 text-center bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 rounded-lg">
          <span className="text-3xl mb-2">⚠️</span>
          <h3 className="font-semibold text-lg">Widget Disconnected</h3>
          <p className="text-sm text-zinc-500 mt-2 break-all font-mono">
            {this.state.error?.message || "Stream or state failed to initialize."}
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

// 2. Inner layout resolving the theme and listening to token readiness
function InnerLayout({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  const { isReady } = useWidgetSDK();

  // CLS Prevention: Display a stable layout skeleton while waiting for the stream
  if (!isReady) {
    return (
      <div className="flex items-center justify-center min-h-[150px] animate-pulse">
        <div className="w-6 h-6 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div className={theme === "dark" ? "dark" : ""}>
      <div className="min-h-screen bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 transition-colors duration-200 antialiased">
        {children}
      </div>
    </div>
  );
}

// 3. Main Root Layout applying necessary tags
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta 
          name="viewport" 
          content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=0" 
        />
      </head>
      <body className="m-0 p-0 font-sans overflow-x-hidden">
        <WidgetErrorBoundary>
          {/* Framework required wrapper component */}
          <WidgetLayout>
            <InnerLayout>{children}</InnerLayout>
          </WidgetLayout>
        </WidgetErrorBoundary>
      </body>
    </html>
  );
}