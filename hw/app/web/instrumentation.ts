// Next.js calls register() once per server start, before the first request is served.
// The NEXT_RUNTIME check must wrap the import so the edge bundle drops pg and friends.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startOnce } = await import('./lib/startup');
    await startOnce();
  }
}
