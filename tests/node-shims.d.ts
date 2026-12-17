/* Minimal Node type shims for tests (project has no @types/node). */
declare module 'node:child_process' {
  export function execFileSync(file: string, args: string[], opts: { cwd: string; encoding: string }): string;
}
declare module 'node:fs' {
  export function existsSync(p: string): boolean;
  export function mkdirSync(p: string, opts: { recursive: boolean }): void;
  export function mkdtempSync(prefix: string): string;
  export function readFileSync(p: string, enc: string): string;
  export function writeFileSync(p: string, data: string): void;
}
declare module 'node:os' { export function tmpdir(): string; }
declare module 'node:path' { export function join(...parts: string[]): string; }
declare const process: { cwd(): string };
