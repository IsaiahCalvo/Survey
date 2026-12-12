// Rows from account_export_walkthru_rows come one per line as
// { table_name, row_data }; the export keeps them as { walkthroughs: [...], ... }.
export type WalkthruExportRow = { table_name: string; row_data: unknown };

export function groupWalkthruRows(rows: WalkthruExportRow[]) {
  const tables: Record<string, unknown[]> = {};
  for (const { table_name, row_data } of rows) {
    if (!tables[table_name]) tables[table_name] = [];
    tables[table_name].push(row_data);
  }
  return tables;
}

// PostgREST answers PGRST205 for a table its schema cache does not have;
// Postgres itself says 42P01.
export function isMissingTable(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  return code === 'PGRST205' || code === '42P01';
}
