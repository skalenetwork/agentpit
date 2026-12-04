import { QueryErrorResetBoundary, useQueryErrorResetBoundary } from "@tanstack/react-query";
import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { Component, type ReactNode, useEffect, useState } from "react";
import { describe, stale } from "./errors";
import { reloading, reloadOnce } from "./reload";
import { EmptyState } from "./site/EmptyState";
import { Button } from "./system/Button";

/*
 * Loading, failure and crash states, on the system: loading is a muted status line; a failure is the system's
 * EmptyState (a panel saying what went wrong) with Try again, or Reload when only a new page helps; a crash is the
 * same, alone on the page. `data-state` marks each one for tests.
 */

export const Loading = ({ label = "Loading" }: { label?: string }) => (
  <p data-state="loading" aria-busy="true" role="status" className="text-label text-muted">
    {label}…
  </p>
);

/**
 * For numbers saved from an earlier visit, shown while the current ones load (`refreshing` in `api.ts`). Spread on the
 * element that holds them: `<div {...marked(old)}>`. The dim is the system's (theme.css, [data-refreshing]).
 */
export const marked = (refreshing: boolean) => (refreshing ? { "data-refreshing": "", "aria-busy": true } : {});

export const Failure = ({ error, onRetry }: { error: unknown; onRetry?: () => void }) => {
  const { text, action } = describe(error);
  // A chunk from before a deploy is gone: reload into the new build once, and only offer the button if that already happened.
  const [updating, setUpdating] = useState(() => stale(error) && reloading());
  useEffect(() => {
    if (stale(error)) setUpdating(reloadOnce());
  }, [error]);
  if (updating) return <Loading label="Updating AgentPit" />;
  const reload = action === "reload" || !onRetry;
  return (
    <div data-state="error" role="alert">
      <EmptyState title={text}>
        <Button tone="secondary" size="sm" onClick={reload ? () => location.reload() : onRetry}>
          {reload ? "Reload" : "Try again"}
        </Button>
      </EmptyState>
    </div>
  );
};

interface Pendingish {
  readonly isError: boolean;
  readonly error: unknown;
  readonly failureCount: number;
  readonly failureReason: unknown;
  readonly refetch: () => unknown;
}

/**
 * What a screen shows while its main data is not there yet: loading; or, as
 * soon as an attempt fails (even while it is still being retried), why, with a
 * way to try now. Never nothing.
 */
export const Pending = ({ query, label }: { query: Pendingish; label?: string }) =>
  query.isError || query.failureCount > 0 ? <Failure error={query.isError ? query.error : query.failureReason} onRetry={() => void query.refetch()} /> : <Loading label={label} />;

/** For a route that failed to load or render: retrying resets failed queries and runs the route again. */
export const RouteError = ({ error, reset }: ErrorComponentProps) => {
  const router = useRouter();
  const queries = useQueryErrorResetBoundary();
  return (
    <Failure
      error={error}
      onRetry={() => {
        queries.reset();
        reset();
        void router.invalidate();
      }}
    />
  );
};

interface BoundaryState {
  readonly error: unknown;
}

/** The last line: anything that escapes the router lands here instead of a white page. */
class Boundary extends Component<{ children: ReactNode; onReset: () => void }, BoundaryState> {
  override state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error };
  }

  override componentDidCatch(error: unknown) {
    console.error("Unhandled error", error);
  }

  override render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return (
      <main data-state="crashed" className="mx-auto flex w-full max-w-narrow grow flex-col justify-center p-5">
        <Failure
          error={error}
          onRetry={() => {
            this.props.onReset();
            this.setState({ error: null });
          }}
        />
      </main>
    );
  }
}

export const ErrorBoundary = ({ children }: { children: ReactNode }) => <QueryErrorResetBoundary>{({ reset }) => <Boundary onReset={reset}>{children}</Boundary>}</QueryErrorResetBoundary>;
