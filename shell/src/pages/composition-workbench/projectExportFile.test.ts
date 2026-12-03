import { describe, expect, it } from 'vitest';
import { exportFileName, exportProjectName } from './projectExportFile';

describe('exportProjectName', () => {
  it('names the project inside the file like the file, so an import lists the same name', () => {
    const now = new Date(2026, 11, 2, 21, 5, 9);
    expect(exportProjectName('', now)).toBe('Project 20261202-210509');
    expect(exportProjectName(' Etude ', now)).toBe('Etude');
    expect(exportFileName('', now)).toBe(`${exportProjectName('', now)}.json`);
  });
});

describe('exportFileName', () => {
  const now = new Date(2026, 11, 2, 21, 5, 9);

  it('uses the trimmed project name', () => {
    expect(exportFileName('  My song  ', now)).toBe('My song.json');
  });

  it('replaces characters a file name cannot hold', () => {
    expect(exportFileName('a\\b/c:d*e?f"g<h>i|j', now)).toBe('a-b-c-d-e-f-g-h-i-j.json');
  });

  it('falls back to the time in 24-hour form when there is no name', () => {
    expect(exportFileName('', now)).toBe('Project 20261202-210509.json');
    expect(exportFileName('   ', now)).toBe('Project 20261202-210509.json');
  });

  it('keeps 24-hour time in the morning, zero padded', () => {
    expect(exportFileName('', new Date(2026, 0, 3, 9, 3, 4))).toBe('Project 20260103-090304.json');
  });
});
