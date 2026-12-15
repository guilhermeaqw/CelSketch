declare module 'sql.js/dist/sql-wasm-inline.js' {
  export default function init(): Promise<{
    Database: new (bytes: Uint8Array) => {
      exec(sql: string): { values: unknown[][] }[];
      prepare(sql: string): {step(): boolean; get(): unknown[]; free(): void};
      close(): void;
    };
  }>;
}
