import { setTimeout as sleep } from 'node:timers/promises';

// Only retry read-only probes. Backups, migrations and uploads run once outside this helper.
const delays = [5, 10, 15, 20, 30, 40];

export async function verifyDeployment(probe, wait = sleep) {
  for (const seconds of delays) {
    try {
      await probe();
      return;
    } catch {
      // A network error may contain private request details.
      console.log(`Deployment verification pending. Retrying in ${seconds}s.`);
      await wait(seconds * 1000);
    }
  }
  await probe();
}
