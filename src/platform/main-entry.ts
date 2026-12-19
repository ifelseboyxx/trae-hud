import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function safeRealpath(filePath: string): string {
  try {
    return realpathSync(filePath);
  } catch {
    return path.resolve(filePath);
  }
}

export function isMainEntry(metaUrl: string, argv1: string | undefined = process.argv[1]): boolean {
  if (!argv1) {
    return false;
  }
  return safeRealpath(fileURLToPath(metaUrl)) === safeRealpath(argv1);
}

/** An entry next to the running one: the bundled `.mjs` in `dist/`, or the `.ts` source when run from a checkout. */
export function siblingEntryPath(selfUrl: string, bundled: string, source: string): string {
  const self = fileURLToPath(selfUrl);
  return path.join(path.dirname(self), self.endsWith('.mjs') ? bundled : source);
}
