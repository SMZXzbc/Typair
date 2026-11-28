import { createApp, VERSION } from './app.mjs';

const app = await createApp();
const address = await app.listen();
console.log(`Typair v${VERSION} is running at http://localhost:${address.port}`);
console.log('Open /lab.html for two independent phone views. Press Ctrl+C to stop.');
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await app.close();
  process.exit(0);
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
