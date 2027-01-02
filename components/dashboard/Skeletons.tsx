"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

export function DashboardSkeleton() {
  return (
    <div className="p-6 space-y-5 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-7 w-56 rounded-lg bg-[#E8DEC9] dark:bg-[#2D231D]" />
          <div className="h-4 w-80 rounded bg-[#EFE8DB] dark:bg-[#261E19]" />
        </div>
        <div className="h-8 w-36 rounded-full bg-[#E8DEC9] dark:bg-[#2D231D]" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="surface-card p-5 h-32">
            <div className="h-3 w-24 rounded bg-[#E8DEC9] dark:bg-[#2D231D] mb-4" />
            <div className="h-8 w-20 rounded bg-[#E2D5BF] dark:bg-[#352A23] mb-2" />
            <div className="h-3 w-32 rounded bg-[#EFE8DB] dark:bg-[#261E19]" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="surface-card p-6 h-72" />
        <div className="surface-card p-6 h-72" />
      </div>
    </div>
  );
}

export function ErrorBanner({
  title = "Unable to load live data",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="m-6 rounded-2xl border border-red-500/25 bg-red-500/5 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-semibold text-red-200">{title}</h3>
          <p className="text-xs text-slate-400 mt-1">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}
