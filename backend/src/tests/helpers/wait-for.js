/** Repeats `check` until it returns something truthy, and returns that. */
export async function waitFor(check, { timeoutMs = 8000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${check}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
