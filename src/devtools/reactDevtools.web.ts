// Registers React inspection/profiling tools for chrome-devtools-mcp.
// This has to execute before react-dom loads, so index.ts imports it first.
// Browser-only: see reactDevtools.ts for the native no-op.
if (__DEV__) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- must stay conditional so production web bundles skip it
  require('react-devtools-cdt-mcp/register');
}

export {};
