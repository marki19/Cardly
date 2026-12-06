// react-devtools-cdt-mcp hooks into react-dom, so it only runs on web.
// Metro resolves reactDevtools.web.ts for the web bundle; this file is the
// native no-op so Expo Go and native builds never load the package.
export {};
