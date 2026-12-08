// Publish the existing synthetic calculation report and verification evidence.
// No new engineering computation is introduced by this packaging step.
import { copyFile, mkdir } from 'node:fs/promises';
await mkdir(new URL('../web/dist/reports/', import.meta.url), { recursive: true });
for (const [source, destination] of [
  ['docs/example-calculation-report.html', 'example-calculation-report.html'],
  ['docs/verification-results.json', 'verification-results.json'],
  ['docs/deployment/public-export-report.html', 'public-study-report.html'],
  ['docs/deployment/public-export-report.json', 'public-study-report.json'],
  ['docs/verification-results.csv', 'verification-results.csv'],
]) {
  await copyFile(new URL('../' + source, import.meta.url), new URL('../web/dist/reports/' + destination, import.meta.url));
}
