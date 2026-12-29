import { Server } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { IStorageProvider } from './storage';
import { AgentWsMessage, JobQueuedEvent, PrintJob } from '@printok/shared-types';
import { hashDeviceToken } from './agentAuth';

/** Whatever can tell a printer's agent that a job is waiting. */
export interface JobNotifier {
  notifyJobQueued(job: PrintJob): unknown;
}

/**
 * The push message for a queued job.
 *
 * Carries no document link. Agents treat a push as a prompt to poll and take
 * the link from the claim, and a revoked device whose socket is still open must
 * not be handed a customer's file.
 */
export function jobQueuedEvent(job: PrintJob): JobQueuedEvent {
  return {
    jobId: job.id,
    printerId: job.printerId,
    tokenNumber: job.tokenNumber,
    fileName: job.fileName,
    fileUrl: '',
    fileChecksum: job.fileChecksum,
    pageCount: job.pageCount,
    copies: job.copies,
    isColor: job.isColor,
    isDuplex: job.isDuplex,
    paperSize: job.paperSize,
    orientation: job.orientation,
  };
}

export class AgentWebSocketServer implements JobNotifier {
  private wss: WebSocketServer;
  private printerSockets = new Map<string, WebSocket>();
  private storage: IStorageProvider;

  constructor(server: Server, storage: IStorageProvider) {
    this.storage = storage;
    this.wss = new WebSocketServer({ server, path: '/ws/agent' });

    this.wss.on('connection', async (ws: WebSocket, req) => {
      // Headers only. The query string was also accepted, and a URL is the
      // worst place to carry a bearer credential: it lands in access logs, in
      // proxy logs and in any error report that echoes the request line, where
      // a device token grants an authenticated agent session for that printer.
      //
      // The project's own client was fixed to stop sending it long ago —
      // AgentSettings.BuildWebSocketUri adds no query string and
      // WebSocketAuthHeaders sends x-agent-device-token or x-agent-api-key — so
      // the server was keeping a channel open that nothing used.
      //
      // Device-scoped token first; the shared printer key remains accepted for
      // agents installed before pairing existed (PRD 7.2).
      const deviceToken = req.headers['x-agent-device-token'] as string | undefined;
      const apiKey = req.headers['x-agent-api-key'] as string | undefined;

      if (!deviceToken && !apiKey) {
        const errPayload: AgentWsMessage = { type: 'AUTH_ERROR', payload: 'Missing credentials' };
        ws.send(JSON.stringify(errPayload));
        ws.close(4001, 'Unauthorized: Missing Credentials');
        return;
      }

      let printer;
      if (deviceToken) {
        const device = await this.storage.getActiveDeviceByTokenHash(hashDeviceToken(deviceToken));
        printer = device ? await this.storage.getPrinter(device.printerId) : undefined;
      } else if (apiKey) {
        printer = await this.storage.getPrinterByApiKey(apiKey);
      }

      if (!printer) {
        const errPayload: AgentWsMessage = { type: 'AUTH_ERROR', payload: 'Invalid credentials' };
        ws.send(JSON.stringify(errPayload));
        ws.close(4001, 'Unauthorized: Invalid Credentials');
        return;
      }

      // Register connection
      this.printerSockets.set(printer.id, ws);

      const successPayload: AgentWsMessage = {
        type: 'AUTH_SUCCESS',
        payload: { printerId: printer.id, printerName: printer.printerName },
      };
      ws.send(JSON.stringify(successPayload));

      ws.on('message', (data: string) => {
        try {
          const message: AgentWsMessage = JSON.parse(data.toString());
          if (message.type === 'PING') {
            const pong: AgentWsMessage = { type: 'PONG' };
            ws.send(JSON.stringify(pong));
          }
        } catch (err) {
          // Ignore malformed ping
        }
      });

      ws.on('close', () => {
        if (this.printerSockets.get(printer.id) === ws) {
          this.printerSockets.delete(printer.id);
        }
      });

      ws.on('error', () => {
        if (this.printerSockets.get(printer.id) === ws) {
          this.printerSockets.delete(printer.id);
        }
      });
    });
  }

  /** Sends the job to the connected agent, if there is one. Never throws. */
  public notifyJobQueued(job: PrintJob): boolean {
    const ws = this.printerSockets.get(job.printerId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    const message: AgentWsMessage = { type: 'JOB_QUEUED', payload: jobQueuedEvent(job) };
    ws.send(JSON.stringify(message));
    return true;
  }
}
