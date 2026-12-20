/** What to show the user for something thrown: backends and browsers throw strings and Errors alike. */
export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
