/** What the user is told when the server can't be reached: on its own page, and in messages. */
export const SERVER_UNREACHABLE = {
  summary: "Can't reach the server",
  detail:
    "TempHire can't reach its server right now. It may be down for a moment, or there may be a " +
    'problem with your network connection. Please try again shortly.',
};

/**
 * What `fetch` fails with when no answer comes, in Chrome and Edge, Firefox, Safari, and Node.
 * Some browser versions add the host in parentheses.  The whole message has to match: a lazy-loaded
 * file that is missing fails with "Failed to fetch dynamically imported module: ...".
 */
const FETCH_FAILED =
  /^(Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|fetch failed)( \(.*\))?$/;

/**
 * Whether a request failed because no answer came from the server, rather than because of what it
 * answered.  It comes in different forms:
 *
 *  - status 0, from `HttpClient` (`HttpErrorResponse`) and from Breeze (its own error);
 *  - from oidc-client-ts, which uses `fetch`: the browser's `TypeError`, or an `ErrorTimeout`.
 *    A `TypeError` is usually a bug in the code, so its message has to be one of `fetch`'s.
 */
export function isServerUnreachable(error: unknown): boolean {
  const { status, name } = (error ?? {}) as { status?: unknown; name?: unknown };
  return (
    status === 0 ||
    name === 'ErrorTimeout' ||
    (error instanceof TypeError && FETCH_FAILED.test(error.message))
  );
}
