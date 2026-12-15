import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { clsx } from "clsx";

type TablePaginationProps = {
  currentPage: number;
  summary?: string;
  totalPages: number;
} & ({ hrefForPage: (page: number) => string; onPageChange?: never } | { hrefForPage?: never; onPageChange: (page: number) => void });

function clampPage(page: number, totalPages: number) {
  return Math.min(Math.max(1, page), Math.max(1, totalPages));
}

function paginationItems(currentPage: number, totalPages: number) {
  const pages = new Set<number>([1, totalPages, currentPage]);

  for (let offset = -1; offset <= 1; offset += 1) {
    const page = currentPage + offset;
    if (page >= 1 && page <= totalPages) {
      pages.add(page);
    }
  }

  if (currentPage <= 3) {
    [2, 3, 4].forEach((page) => {
      if (page <= totalPages) pages.add(page);
    });
  }

  if (currentPage >= totalPages - 2) {
    [totalPages - 3, totalPages - 2, totalPages - 1].forEach((page) => {
      if (page >= 1) pages.add(page);
    });
  }

  const sortedPages = [...pages].sort((left, right) => left - right);
  const items: Array<number | "ellipsis"> = [];

  sortedPages.forEach((page, index) => {
    const previous = sortedPages[index - 1];
    if (previous && page - previous > 1) {
      items.push("ellipsis");
    }
    items.push(page);
  });

  return items;
}

function PageLink({
  children,
  disabled = false,
  href,
  onClick,
  label,
}: {
  children: React.ReactNode;
  disabled?: boolean;
  href: string;
  onClick?: () => void;
  label?: string;
}) {
  const className = clsx(
    "-ml-px inline-flex h-9 min-w-9 items-center justify-center border border-border bg-white px-2 text-sm font-bold text-navy transition first:ml-0 first:rounded-l-sm last:rounded-r-sm sm:h-12 sm:min-w-12 sm:px-4 sm:text-base",
    !disabled && "hover:bg-surface hover:text-brand-accent",
    disabled && "pointer-events-none cursor-not-allowed opacity-45",
  );
  if (onClick) return <button type="button" aria-label={label} disabled={disabled} className={className} onClick={onClick}>{children}</button>;
  return (
    <Link
      aria-disabled={disabled}
      aria-label={label}
      className={className}
      href={href}
    >
      {children}
    </Link>
  );
}

function ActivePage({ page }: { page: number }) {
  return (
    <span
      aria-current="page"
      className="relative z-[1] -ml-px inline-flex h-9 min-w-9 items-center justify-center border border-ink bg-ink px-2 text-sm font-bold text-white first:ml-0 first:rounded-l-sm last:rounded-r-sm sm:h-12 sm:min-w-12 sm:px-4 sm:text-base"
    >
      {page.toLocaleString("en-US")}
    </span>
  );
}

export function TablePagination({
  currentPage,
  hrefForPage,
  summary,
  totalPages,
  onPageChange,
}: TablePaginationProps) {
  const lastPage = Math.max(1, totalPages);

  if (lastPage <= 1) {
    return null;
  }

  const page = clampPage(currentPage, lastPage);
  const items = paginationItems(page, lastPage);
  const pageSummary = summary ?? `Page ${page.toLocaleString("en-US")} of ${lastPage.toLocaleString("en-US")}`;

  return (
    <footer className="flex max-w-full justify-center overflow-x-auto py-5 text-sm text-muted-foreground">
      <p className="sr-only">{pageSummary}</p>
      <nav aria-label="Pagination" className="inline-flex shrink-0 items-center shadow-sm">
        <PageLink label="Previous page" disabled={page <= 1} href={hrefForPage?.(clampPage(page - 1, lastPage)) ?? "#"} onClick={onPageChange ? () => onPageChange(clampPage(page - 1, lastPage)) : undefined}>
          <ChevronLeft className="h-5 w-5" />
        </PageLink>

        {items.map((item, index) =>
          item === "ellipsis" ? (
            <span
              className="-ml-px inline-flex h-9 min-w-9 items-center justify-center border border-border bg-white px-2 text-sm font-bold text-navy sm:h-12 sm:min-w-12 sm:px-4 sm:text-base"
              key={`ellipsis-${index}`}
            >
              ...
            </span>
          ) : item === page ? (
            <ActivePage key={item} page={item} />
          ) : (
            <PageLink label={`Go to page ${item}`} href={hrefForPage?.(item) ?? "#"} onClick={onPageChange ? () => onPageChange(item) : undefined} key={item}>
              {item.toLocaleString("en-US")}
            </PageLink>
          ),
        )}

        <PageLink label="Next page" disabled={page >= lastPage} href={hrefForPage?.(clampPage(page + 1, lastPage)) ?? "#"} onClick={onPageChange ? () => onPageChange(clampPage(page + 1, lastPage)) : undefined}>
          <ChevronRight className="h-5 w-5" />
        </PageLink>
      </nav>
    </footer>
  );
}
