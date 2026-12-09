/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 云端曲库根地址（含 catalog.json 与 <id>.score.json），留空则使用同源 scores/。 */
  readonly VITE_SCORE_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
