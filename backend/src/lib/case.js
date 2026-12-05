/**
 * Convert a snake_case string into camelCase.
 *
 * Example:
 * wallet_no -> walletNo
 */
export function toCamelCase(value) {
  return value.replace(/_([a-z])/g, (_, letter) =>
    letter.toUpperCase()
  );
}

/**
 * Convert the keys of one database row into camelCase.
 */
export function mapRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return row;
  }

  const result = {};

  for (const [key, value] of Object.entries(row)) {
    result[toCamelCase(key)] = value;
  }

  return result;
}

/**
 * Convert an array of database rows.
 */
export function mapRows(rows) {
  return rows.map(mapRow);
}