/**
 * Review dashboard and phone "Mark moment" button.
 *
 *   npm run dashboard -- --root "D:/Vicepulse/recordings"
 *   npm run dashboard -- --root "D:/Vicepulse/recordings" --lan      (so your phone can open it)
 *
 * Shows every clips.json found below --root (run `npm run clip -- ... --out` into a folder under it).
 * Saves your approve/reject choices next to each clips.json, and your phone taps in <root>/live-markers.json.
 */
import { loadEnv } from '../src/ai/env';
import { startDashboard } from '../src/dashboard';

loadEnv();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

(async () => {
  const root = arg('root');
  if (!root) {
    console.error('Usage: npm run dashboard -- --root "D:/Vicepulse/recordings" [--port 4173] [--lan]');
    process.exit(1);
  }
  const lan = process.argv.includes('--lan');
  const d = await startDashboard({ root, port: arg('port') ? Number(arg('port')) : undefined, lan });
  console.log(`\nVicePulse dashboard is running.\n  Open on this computer: ${d.localUrl}`);
  if (lan) {
    console.log(`  Open on your phone (same Wi-Fi):  ${d.lanUrl ?? '(no network address found)'}`);
    console.log(`  Mark-moment button for your phone: ${d.markUrl}`);
    console.log('  Anyone with that link can see your clips while this is running. Stop it with Ctrl+C when done.');
  } else {
    console.log(`  Mark-moment page: ${d.markUrl}   (add --lan to open it from your phone)`);
  }
  console.log('  Stop with Ctrl+C.\n');
})().catch((e) => {
  console.error(e?.code === 'EADDRINUSE' ? 'That port is already in use. Close the other dashboard or pass --port 4174.' : e);
  process.exit(1);
});
