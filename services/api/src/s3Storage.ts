import fs from 'fs';
import path from 'path';
import { createDocumentLink } from './documentLinks';

/** The R2 binding, set by the Worker. Unset in Node, where files go to local disk. */
let documentBucket: any = null;

export function setDocumentBucket(bucket: unknown): void {
  documentBucket = bucket;
}

export interface StorageObjectResult {
  s3Key: string;
  fileUrl: string;
  presignedUploadUrl?: string;
  presignedDownloadUrl?: string;
}

/**
 * How long a minted download link is good for.
 *
 * Short on purpose. The link used to be generated once at upload with an hour's
 * life and then stored on the job row, which made it a standing bearer token
 * for the document: anyone who came by the job id within the hour could
 * download a customer's file with no credential at all. It is now minted on
 * demand, for the authenticated agent that is about to print, and expires
 * before it can be passed around.
 */
const DOWNLOAD_URL_TTL_SECONDS = 300;

/** Content types for what the upload form actually accepts. */
const CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export class S3StorageService {
  private localStorageDir: string;

  constructor() {
    this.localStorageDir = path.resolve(process.cwd(), 'tmp_storage');
    if (documentBucket) return;

    // Production never falls back to local disk: it would write customers'
    // documents to a filesystem that vanishes on restart.
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Refusing to start: no document bucket is bound.');
    }
    fs.mkdirSync(this.localStorageDir, { recursive: true });
  }

  /**
   * The object name for a job's document: the job id and nothing else.
   *
   * The customer's filename used to be interpolated straight in, so
   * `"../../../etc/cron.d/x.pdf"` walked out of the storage directory and wrote
   * attacker bytes wherever it landed — and, pointed back inside, overwrote
   * another pending job's document, so the shop printed the attacker's content
   * under someone else's token. The extension check did not help: it used
   * `lastIndexOf('.')`, which reads that path as a perfectly good `.pdf`.
   *
   * The job id is ours and is hex, so the whole key is now trusted by
   * construction. The customer's own filename is still kept on the job row for
   * the queue to display; it just no longer decides where anything is written.
   */
  private static storageKeyFor(jobId: string, fileName: string): string {
    const safeJobId = path.basename(jobId).replace(/[^A-Za-z0-9._-]/g, '');
    const ext = path.extname(path.basename(fileName || '')).toLowerCase().replace(/[^a-z0-9.]/g, '');
    return `temp_docs/${safeJobId}${ext}`;
  }

  /**
   * Where a key lives on local disk, proven to be inside the storage directory.
   *
   * Belt to the braces of the key construction above: even if a key reached
   * here with traversal in it, this refuses rather than writing outside.
   */
  private localPathFor(s3Key: string): string {
    const resolved = path.resolve(this.localStorageDir, path.basename(s3Key));
    const root = this.localStorageDir + path.sep;

    if (!resolved.startsWith(root)) {
      throw new Error('Refusing to touch a storage path outside the storage directory.');
    }

    return resolved;
  }

  /**
   * Save temporary document payload.
   *
   * Deliberately returns an empty `fileUrl`. A usable link is minted on demand
   * by `createDownloadUrl` for the authenticated agent that is about to print,
   * rather than stored on the job row where it outlived the job's need for it.
   */
  public async storeDocument(
    jobId: string,
    fileName: string,
    fileBase64: string
  ): Promise<StorageObjectResult> {
    const s3Key = S3StorageService.storageKeyFor(jobId, fileName);
    const fileBuffer = Buffer.from(fileBase64, 'base64');

    if (documentBucket) {
      await documentBucket.put(s3Key, fileBuffer, {
        httpMetadata: { contentType: CONTENT_TYPES[path.extname(s3Key)] || 'application/octet-stream' },
        customMetadata: { jobId },
      });
    } else {
      fs.writeFileSync(this.localPathFor(s3Key), fileBuffer);
    }

    return { s3Key, fileUrl: '' };
  }

  /**
   * A short-lived link to a stored document, for a caller already authorised to
   * have it.
   *
   * Returns null when the object is gone, which is the normal case for a job
   * whose document has been purged — the caller reports that rather than
   * handing the agent a link to nothing.
   */
  public async createDownloadUrl(s3Key: string): Promise<string | null> {
    if (!s3Key) return null;

    if (documentBucket) {
      // Asked rather than assumed, so a missing document is reported to the
      // shop instead of failing on the counter PC.
      if (!(await documentBucket.head(s3Key))) return null;
      return createDocumentLink(s3Key, DOWNLOAD_URL_TTL_SECONDS);
    }

    // Local fallback: the agent accepts a data URI, so the bytes are read at
    // the moment they are needed instead of being kept in the database.
    try {
      const localFilePath = this.localPathFor(s3Key);
      if (!fs.existsSync(localFilePath)) return null;
      const contentType = CONTENT_TYPES[path.extname(s3Key)] || 'application/octet-stream';
      return `data:${contentType};base64,${fs.readFileSync(localFilePath).toString('base64')}`;
    } catch (err) {
      console.warn('[S3 Storage] Could not read a stored document from local storage:', err);
      return null;
    }
  }

  /**
   * Immediate document deletion for privacy upon print completion
   */
  public async deleteDocument(s3Key: string): Promise<void> {
    if (!s3Key) return;

    if (documentBucket) {
      // Left to throw. Both callers handle it, and swallowing it here marked
      // documents as purged while they were still in the bucket.
      await documentBucket.delete(s3Key);
      return;
    }

    try {
      const localFilePath = this.localPathFor(s3Key);
      if (fs.existsSync(localFilePath)) {
        fs.unlinkSync(localFilePath);
        console.log('[S3 Storage] Deleted local stored document for job', path.basename(s3Key));
      }
    } catch (err) {
      console.warn('[S3 Storage] Failed to delete a local stored document:', err);
    }
  }
}
