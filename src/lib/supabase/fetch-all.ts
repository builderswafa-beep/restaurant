import "server-only";

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

const PAGE = 1000; // PostgREST returns at most this many rows per response
const PARALLEL = 4;
const MAX_ROWS = 200_000;

/**
 * Reads every row of a query, page by page, so totals and exports are never cut
 * short by the API's row cap. `page` must build a fresh query with a stable order.
 * Fails loudly rather than returning part of the data.
 */
export async function fetchAllRows<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>, what: string): Promise<T[]> {
  const read = async (index: number) => {
    const { data, error } = await page(index * PAGE, (index + 1) * PAGE - 1);
    if (error) throw new Error(`Could not load ${what}: ${error.message}`);
    return data ?? [];
  };
  const rows = await read(0);
  if (rows.length < PAGE) return rows;
  for (let next = 1; next * PAGE < MAX_ROWS; next += PARALLEL) {
    const pages = await Promise.all(Array.from({ length: PARALLEL }, (_, i) => read(next + i)));
    for (const p of pages) for (const row of p) rows.push(row);
    if (pages.some((p) => p.length < PAGE)) return rows;
  }
  throw new Error(`Too many ${what} to load (more than ${MAX_ROWS}).`);
}
