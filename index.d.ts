export type Image = string | Uint8Array;
export type Json = Record<string, any>;

export class CamlyError extends Error {
  status: number;
  type?: string;
  code?: string;
  request_id?: string;
}

export interface CamlyOptions { apiKey?: string; baseUrl?: string; timeout?: number; maxRetries?: number }

export class Camly {
  constructor(options?: CamlyOptions);
  runs: {
    create(body: { config?: Json; agent?: string; version?: number; image?: Image; images?: Image[]; reference_image?: Image; camera?: string; at?: string; idempotencyKey?: string; [k: string]: any }): Promise<Json>;
    list(params?: Json): Promise<Json>;
    get(id: string): Promise<Json>;
  };
  agents: {
    create(name: string, config: Json, extra?: Json): Promise<Json>;
    list(params?: Json): Promise<Json>;
    get(id: string): Promise<Json>;
    addVersion(id: string, config: Json, extra?: Json): Promise<Json>;
  };
  cameras: {
    create(name: string, fields?: Json): Promise<Json>;
    list(params?: Json): Promise<Json>;
    get(id: string): Promise<Json>;
    update(id: string, fields: Json): Promise<Json>;
    delete(id: string): Promise<Json>;
    sendFrame(id: string, image: Image, trigger?: 'schedule' | 'motion'): Promise<Json>;
    lookback(id: string, from: string, to: string, fields?: Json): Promise<Json>;
    uploadUrl(id: string): Promise<Json>;
  };
  monitors: {
    create(name: string, camera: string, agent: string, fields?: Json): Promise<Json>;
    list(params?: Json): Promise<Json>;
    get(id: string): Promise<Json>;
    update(id: string, fields: Json): Promise<Json>;
    delete(id: string): Promise<Json>;
    pause(id: string): Promise<Json>;
    resume(id: string): Promise<Json>;
  };
  incidents: { list(params?: Json): Promise<Json>; get(id: string): Promise<Json>; evidence(id: string): Promise<Buffer> };
  lookbacks: { list(params?: Json): Promise<Json>; get(id: string): Promise<Json>; picture(id: string): Promise<Buffer>; wait(id: string, opts?: { timeout?: number; every?: number }): Promise<Json> };
  webhookEndpoints: { create(url: string, fields?: Json): Promise<Json>; list(): Promise<Json>; delete(id: string): Promise<Json> };
  check(image: Image, question: string, config?: Json & { type?: string }): Promise<Json>;
  detect(image: Image, classes?: string[] | 'auto'): Promise<Json>;
  read(image: Image, question: string, expect?: string): Promise<Json>;
  chat(messages: { role: 'user' | 'assistant'; content: string }[], opts?: { image?: Image; incidents?: Json; language?: 'en' | 'fr' }): Promise<Json>;
  balance(): Promise<Json>;
  request(method: string, path: string, opts?: { json?: any; params?: Json; raw?: boolean; headers?: Record<string, string> }): Promise<any>;
}

export function verifyWebhook(body: string | Uint8Array, signature: string, secret: string, toleranceSeconds?: number): Json;
export default Camly;
