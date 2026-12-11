import { ApiError } from '~/services/api/client';

/** What a failed request says to people: our own failures in plain words, the code in small print. */
export const SERVER_ERROR_TEXT = 'Something went wrong on our side. Try again in a moment.';

/** The message and the small status line for an error (a 5xx never shows the server's raw text). */
export function describeError(
  error: unknown,
  fallback?: string,
): { message: string | undefined; code: string | null } {
  if (error instanceof ApiError) {
    if (error.status >= 500) return { message: SERVER_ERROR_TEXT, code: `Error ${error.status}` };
    return { message: error.message || fallback, code: null };
  }
  if (error instanceof Error && error.message) return { message: error.message, code: null };
  return { message: fallback, code: null };
}
