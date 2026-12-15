import { createElement } from "react";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { TablePagination } from "./table-pagination";
vi.stubGlobal("React", React);
afterAll(() => vi.unstubAllGlobals());

describe("table pagination modes", () => {
  it("preserves link-based navigation for existing tables", () => {
    const html = renderToStaticMarkup(createElement(TablePagination, { currentPage: 1, totalPages: 3, hrefForPage: (page: number) => `/table?page=${page}` }));
    expect(html).toContain('href="/table?page=2"');
    expect(html).toContain('aria-label="Next page"');
    expect(html).not.toContain("<button");
  });
  it("renders native buttons for a controlled project list", () => {
    const html = renderToStaticMarkup(createElement(TablePagination, { currentPage: 1, totalPages: 3, onPageChange: () => {} }));
    expect(html).toContain('<button type="button" aria-label="Previous page" disabled=""');
    expect(html).toContain('aria-label="Go to page 2"');
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain("href=");
  });
  it("omits unnecessary navigation for a single page", () => {
    expect(renderToStaticMarkup(createElement(TablePagination, { currentPage: 1, totalPages: 1, onPageChange: () => {} }))).toBe("");
  });
});
