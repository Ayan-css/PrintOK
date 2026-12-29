// The slice of the Workers runtime this service uses. Declared here rather than
// taken from @cloudflare/workers-types, whose globals collide with @types/node.

declare module 'cloudflare:node' {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}

declare module 'cloudflare:workers' {
  export interface DurableObjectState {
    acceptWebSocket(ws: any): void;
    getWebSockets(): any[];
    setWebSocketAutoResponse(pair: any): void;
    storage: {
      get<T>(key: string): Promise<T | undefined>;
      put(key: string, value: unknown): Promise<void>;
      deleteAll(): Promise<void>;
      setAlarm(at: number): Promise<void>;
    };
  }
  export class DurableObject {
    protected ctx: DurableObjectState;
    protected env: any;
    constructor(ctx: DurableObjectState, env: any);
  }
}

declare const WebSocketPair: { new (): { 0: any; 1: any } };
declare const WebSocketRequestResponsePair: { new (request: string, response: string): any };

declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs';
