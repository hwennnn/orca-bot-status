// The few Node APIs src/cli.ts uses. Orca's typings leave Node out, and this plugin ships no
// node_modules, so these stand in for @types/node.
declare module 'node:child_process' {
  export type ExecFileError = Error & { code?: string | number; killed?: boolean; signal?: string | null }
  export function execFile(
    file: string,
    args: string[],
    options: { timeout?: number; maxBuffer?: number; windowsHide?: boolean; shell?: boolean },
    callback: (error: ExecFileError | null, stdout: string, stderr: string) => void
  ): unknown
}
declare module 'node:fs' {
}
declare module 'node:path' {
  export function dirname(path: string): string
  export function join(...parts: string[]): string
}
declare const process: { env: Record<string, string | undefined>; execPath: string }
