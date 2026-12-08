/** The text of an error for a message: its message, or the value itself when it is not an Error. */
export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));
