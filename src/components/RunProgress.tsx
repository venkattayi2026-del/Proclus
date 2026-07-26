"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export interface ProgressStep {
  key: string;
  label: string;
}

interface StatusResponse {
  stage: string;
  stageDetail: string | null;
  stats: Record<string, number> | null;
}

const TERMINAL_STAGES = new Set(["awaiting_review", "approved", "rejected", "failed"]);

/**
 * Live progress view for a research/discovery run executing in the
 * background (see the Server Actions using Next.js `after()`). Polls a tiny
 * status endpoint and shows a real stepper instead of a spinner with no
 * information -- this is what actually answers "is this still working?"
 * for a process that can take minutes, which a static pending button can't.
 */
export function RunProgress({
  runId,
  steps,
  initialStage,
  initialStageDetail,
}: {
  runId: string;
  steps: ProgressStep[];
  initialStage: string;
  initialStageDetail: string | null;
}) {
  const router = useRouter();
  const [stage, setStage] = useState(initialStage);
  const [stageDetail, setStageDetail] = useState(initialStageDetail);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    if (TERMINAL_STAGES.has(stage)) return;
    if (startedAt.current === null) startedAt.current = Date.now();

    const poll = setInterval(async () => {
      try {
        const res = await fetch(`/api/research/${runId}/status`, { cache: "no-store" });
        if (!res.ok) return;
        const data: StatusResponse = await res.json();
        setStage(data.stage);
        setStageDetail(data.stageDetail);
        if (TERMINAL_STAGES.has(data.stage)) {
          router.refresh();
        }
      } catch {
        // Transient network hiccup while polling -- try again next tick.
      }
    }, 1500);

    const tick = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - (startedAt.current ?? Date.now())) / 1000));
    }, 1000);

    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [stage, runId, router]);

  const currentIndex = steps.findIndex((s) => s.key === stage);
  const isFailed = stage === "failed";

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {isFailed ? "Run failed" : "Working…"}
        </h2>
        {!isFailed && (
          <span className="text-xs tabular-nums text-neutral-400">
            {elapsedSeconds}s elapsed
          </span>
        )}
      </div>

      <ol className="mt-4 space-y-3">
        {steps.map((step, i) => {
          const done = !isFailed && currentIndex > i;
          const current = !isFailed && currentIndex === i;
          const stepFailed = isFailed && currentIndex === i;
          return (
            <li key={step.key} className="flex items-center gap-3 text-sm">
              {done && (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                  <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                    <path
                      fillRule="evenodd"
                      d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.4 7.4a1 1 0 0 1-1.4 0L3.3 9.5a1 1 0 1 1 1.4-1.4l3.9 3.9 6.7-6.7a1 1 0 0 1 1.4 0Z"
                      clipRule="evenodd"
                    />
                  </svg>
                </span>
              )}
              {current && (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                </span>
              )}
              {stepFailed && (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500 text-white text-xs font-bold">
                  ×
                </span>
              )}
              {!done && !current && !stepFailed && (
                <span className="h-5 w-5 shrink-0 rounded-full border-2 border-neutral-200 dark:border-neutral-700" />
              )}
              <span
                className={
                  done
                    ? "text-neutral-400 line-through decoration-neutral-300 dark:text-neutral-500"
                    : current
                      ? "font-medium text-neutral-900 dark:text-neutral-100"
                      : stepFailed
                        ? "font-medium text-red-600 dark:text-red-400"
                        : "text-neutral-400"
                }
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>

      {stageDetail && (
        <p
          className={`mt-4 rounded-lg px-3 py-2 text-xs ${
            isFailed
              ? "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-400"
              : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
          }`}
        >
          {stageDetail}
        </p>
      )}

      {!isFailed && (
        <p className="mt-4 text-xs text-neutral-400">
          This page updates automatically — no need to refresh. Free-tier providers can take a
          few minutes.
        </p>
      )}
    </div>
  );
}
