"use client";

import { ErrorBanner } from "@/components/dashboard/Skeletons";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorBanner
      title="Dashboard view encountered an error"
      message={error.message || "Unexpected runtime error."}
      onRetry={reset}
    />
  );
}
