"use client";

export default function SuiteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="empty">
      <h3>Something went wrong</h3>
      <p>{error.message || "The page could not be loaded."}</p>
      <button type="button" className="btn btn-secondary" onClick={() => reset()}>
        Try again
      </button>
    </div>
  );
}
