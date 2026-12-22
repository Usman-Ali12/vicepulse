/** Loads .env from the current folder if it exists, so API keys don't have to be typed each time. */
export function loadEnv(): void {
  try {
    (process as any).loadEnvFile?.('.env');
  } catch {
    /* no .env file */
  }
}
