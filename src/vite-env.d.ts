/// <reference types="vite/client" />

export {};

declare global {
  interface ImportMetaEnv {
    readonly PUBLIC_POSTHOG_KEY?: string;
    readonly PUBLIC_CF_BEACON_TOKEN?: string;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}
