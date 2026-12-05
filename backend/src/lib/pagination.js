const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/**
 * Calculate pagination values.
 *
 * Validation of the query parameters happens in Zod.
 * This function calculates the SQL offset.
 */
export function getPagination(query = {}) {
  const page = Number(query.page ?? DEFAULT_PAGE);

  const pageSize = Math.min(
    Number(query.pageSize ?? DEFAULT_PAGE_SIZE),
    MAX_PAGE_SIZE,
  );

  const offset = (page - 1) * pageSize;

  return {
    page,
    pageSize,
    offset,
  };
}

/**
 * Construct the standard paginated API response.
 */
export function buildPagination(items, page, pageSize, total) {
  return {
    items,
    page,
    pageSize,
    total,
  };
}
