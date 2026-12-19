import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolves a bare command name to an absolute path using only the absolute directories on `PATH`. Windows looks a
 * bare name up in the working directory before `PATH`, so spawning `git` inside a repository could run a planted
 * `git.exe`; an absolute path is never looked up. Only `.exe` is tried on Windows: it is the one kind Node starts
 * without a shell.
 */
export function findExecutable(name: string, env: NodeJS.ProcessEnv): string | null {
  const isWindows = process.platform === 'win32';
  // A copied Windows environment keeps the original key spelling, usually `Path`.
  const pathKey = isWindows ? Object.keys(env).find((key) => key.toUpperCase() === 'PATH') : 'PATH';
  const dirs = (pathKey === undefined ? '' : (env[pathKey] ?? '')).split(path.delimiter);
  const file = isWindows ? `${name}.exe` : name;
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, file);
    try {
      if (!fs.statSync(candidate).isFile()) continue;
      if (!isWindows) fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // Missing or not executable: try the next directory.
    }
  }
  return null;
}
