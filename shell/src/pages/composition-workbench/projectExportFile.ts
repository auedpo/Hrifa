/** Two-digit zero padding for date parts. */
const pad = (value: number) => String(value).padStart(2, '0');

/**
 * The name an exported project carries: its own name, or `Project YYYYMMDD-HHMMSS` (local
 * 24-hour time) when it has none, so the project inside matches the file it is offered under.
 */
export function exportProjectName(name: string, now: Date): string {
  const trimmed = name.trim();
  if (trimmed) {
    return trimmed;
  }
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `Project ${date}-${time}`;
}

/**
 * The file name an exported project is offered under: `exportProjectName` plus `.json`, with
 * characters a file name cannot hold turned into `-`.
 */
export function exportFileName(name: string, now: Date): string {
  return `${exportProjectName(name, now).replace(/[\\/:*?"<>|]/g, '-')}.json`;
}
