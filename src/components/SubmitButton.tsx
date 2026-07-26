"use client";

import { useFormStatus } from "react-dom";

/**
 * Several server actions in this app (discovery, research runs) take
 * 15-60+ seconds on free-tier LLM/search providers. A plain <button
 * type="submit"> gives zero feedback while that's in flight -- it looks
 * identical to a broken/unresponsive button, which is exactly what it looked
 * like during testing (the action was actually succeeding, just silently,
 * over a minute later). This makes the wait visible and stops the button
 * from being clickable again mid-submission.
 */
export function SubmitButton({
  children,
  pendingText,
  className,
}: {
  children: React.ReactNode;
  pendingText: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${className} disabled:cursor-not-allowed disabled:opacity-60`}>
      {pending ? (
        <span className="inline-flex items-center gap-2">
          <span
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
            aria-hidden="true"
          />
          {pendingText}
        </span>
      ) : (
        children
      )}
    </button>
  );
}
