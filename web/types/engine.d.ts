// Engine modules imported as-is (../core, ../sdk) so the browser seals, opens and signs with the code we test.
declare module "*core/sealing.mjs" {
  export interface Box { v: number; to: string; epk: string; iv: string; ct: string }
  export interface SealKey { publicKey: string; privateKey: CryptoKey; seed: Uint8Array }
  export function seal(toPublicHex: string, context: string, data: string | Uint8Array): Promise<Box>;
  export function sealJSON(toPublicHex: string, context: string, obj: unknown): Promise<Box>;
  export function openJSON<T = unknown>(key: SealKey, context: string, box: Box): Promise<T>;
  export function newKey(): Promise<SealKey>;
  export function keyFromSignature(signatureHex: string): Promise<SealKey>;
  export function sealingMessage(brand: string, origin: string, address: string): string;
}
declare module "*core/terms.mjs" {
  export const LIMITS: { sourceChars: number; exploitChars: number; summaryMin: number; summaryMax: number; maxAttempts: number; minHours: number; maxHours: number; maxScenarioEth: number };
  export function checkCondition(c: unknown): string | null;
  export function describeCondition(c: unknown): string;
  export function makeTerms(o: { source: string; condition: unknown; scenarioEth?: string }): Record<string, unknown>;
}
declare module "*sdk/client.mjs" {
  import type { SealKey } from "*core/sealing.mjs";
  export class Client {
    constructor(base: string, wallet: unknown);
    base: string; key?: SealKey; cfg?: Record<string, unknown>;
    api<T = any>(method: string, p: string, body?: unknown): Promise<T>;
    signIn(): Promise<Client>;
    post(o: { source: string; condition: unknown; scenarioEth?: string; bountyUsdg: string; maxAttempts: number; deadlineHours: number; summary: string }): Promise<any>;
    approve(id: string, worker: string): Promise<any>;
    lock(id: string): Promise<any>;
    runDetails(id: string): Promise<any[]>;
    refund(id: string): Promise<any>;
    release(id: string): Promise<any>;
    request(id: string): Promise<any>;
    terms(id: string): Promise<any>;
    submit(id: string, exploitSource: string): Promise<any>;
    settle(id: string, txHash?: string): Promise<any>;
  }
}
