/** Minimal types for the Node fs calls used by tests (the project has no @types/node). */
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
  export function existsSync(path: string): boolean;
}
