import { sql } from 'kysely';

/** A time with all its digits. A `Date` has fewer, and would skip rows between two pages. */
export const exactly = (column: string) =>
  sql<string>`to_char(${sql.ref(column)} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as(
    'exactly',
  );
