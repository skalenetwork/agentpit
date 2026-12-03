import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/** The old breadcrumb row, until the screens that use it move onto the system's PageHead (its trail). */
export const Crumbs = ({ current, children }: { current: string; children?: ReactNode }) => (
  <div className="flex h-7.5 items-center justify-between gap-3">
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-2 font-medium">
        <li className="shrink-0">
          <Link to="/" className="whitespace-nowrap text-muted transition-colors duration-150 hover:text-ink">
            My agents
          </Link>
        </li>
        <li className="text-faint" aria-hidden="true">
          /
        </li>
        <li className="min-w-0 truncate" aria-current="page">
          {current}
        </li>
      </ol>
    </nav>
    {children}
  </div>
);
