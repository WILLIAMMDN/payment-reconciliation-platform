import { EvidenceCaptureSource, EvidenceUploadIntentResponse, PaymentMethod } from '../data-access/payments-http.models';

export type CaptureContextType = 'STANDALONE' | 'SALE';

export interface StandaloneCaptureContext {
  readonly type: 'STANDALONE';
  readonly methodHint?: PaymentMethod;
}

export interface SaleCaptureContext {
  readonly type: 'SALE';
  readonly saleId: string;
  readonly saleNumber?: string;
  readonly totalAmount?: string;
  readonly currency?: string;
  readonly methodHint?: PaymentMethod;
  readonly paymentId?: string;
}

export type CaptureEntryContext = StandaloneCaptureContext | SaleCaptureContext;

export type CaptureOrigin = 'QADRA_SALE' | 'QUICK_CAPTURE' | 'EXTERNAL_SYSTEM';

export type CaptureQueueStage =
  | 'LOCAL_CAPTURED'
  | 'OCR_COMPLETED'
  | 'WAITING_CONFIRMATION'
  | 'PENDING_PAYMENT_CREATION'
  | 'PENDING_UPLOAD'
  | 'PENDING_FINALIZE'
  | 'SYNCED'
  | 'FAILED';

export type CaptureOcrStatus = 'idle' | 'reading' | 'found' | 'review' | 'unreadable';

export interface CaptureQueueRecord {
  readonly id: string; // client_capture_id (UUID)
  readonly businessId: string; // Tenant scope captured at creation
  readonly entryContext: CaptureEntryContext;
  readonly source: EvidenceCaptureSource;
  readonly capturedAt: string;
  readonly imageBlob: Blob;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly sha256?: string;
  readonly amount?: string | null; // Canonical exact decimal string e.g. "25.00"
  readonly currency: string;
  readonly method?: PaymentMethod | null;
  readonly operationCode?: string | null;
  readonly recipient?: string | null;
  readonly occurredAt?: string | null;
  readonly ocrStatus: CaptureOcrStatus;
  readonly ocrConfidence?: number;
  readonly stage: CaptureQueueStage;
  readonly operatorConfirmed?: boolean;
  readonly confirmedAt?: string | null;
  readonly paymentId?: string | null;
  readonly evidenceId?: string | null;
  readonly uploadIntent?: EvidenceUploadIntentResponse | null;
  readonly idempotencyKeys: {
    readonly paymentKey: string;
    readonly finalizeKey: string;
  };
  readonly retryCount: number;
  readonly lastAttemptAt?: string | null;
  readonly lastError?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly syncedAt?: string | null;
}

export class StoragePreservationError extends Error {
  constructor(message: string, public readonly originalError?: unknown) {
    super(message);
    this.name = 'StoragePreservationError';
  }
}
