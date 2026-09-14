/**
 * Minimal ambient surface of the Supabase Edge runtime used by `index.ts`.
 *
 * It exists so the entrypoint is type-checked by the repository TypeScript pass
 * without pulling the full Deno type package into the Node toolchain.
 */
declare namespace Deno {
  const env: {
    get(key: string): string | undefined;
  };

  function serve(handler: (request: Request) => Response | Promise<Response>): unknown;
}
