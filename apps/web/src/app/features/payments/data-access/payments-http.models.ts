export type PaymentMethod = 'CASH' | 'YAPE' | 'PLIN' | 'BANK_TRANSFER';
export type PaymentVerificationStatus = 'RECORDED';

export interface PaymentCreateRequest {
  readonly sale_id: string;
  readonly method: PaymentMethod;
  readonly amount: string; // Exact decimal string equal to sale total e.g. "150.50"
  readonly currency: string; // ISO 4217 e.g. "PEN"
}

export type CashPaymentCreateRequest = PaymentCreateRequest;

export interface PaymentAllocationRead {
  readonly payment_id: string;
  readonly sale_id: string;
  readonly allocated_amount: string;
  readonly currency: string;
}

export interface QuickCapturePaymentCreateRequest {
  readonly client_capture_id: string;
  readonly method: PaymentMethod;
  readonly amount: string; // Exact decimal string > 0 e.g. "18.50"
  readonly currency: string; // "PEN"
  readonly occurred_at: string; // ISO 8601 with timezone offset
}

export interface PaymentRead {
  readonly id: string;
  readonly business_id: string;
  readonly shift_id: string | null;
  readonly created_by_user_id: string;
  readonly method: PaymentMethod;
  readonly amount: string;
  readonly currency: string;
  readonly verification_status: PaymentVerificationStatus;
  readonly duplicate_status?: string;
  readonly source?: 'QADRA_SALE' | 'QUICK_CAPTURE' | 'EXTERNAL_SYSTEM';
  readonly client_capture_id?: string | null;
  readonly external_sale_id?: string | null;
  readonly occurred_at: string;
  readonly created_at: string;
  readonly allocation: PaymentAllocationRead | null;
  readonly evidence_status?: string;
  readonly evidence_count?: number;
}

export type CashPaymentRead = PaymentRead;

export type EvidenceCaptureSource = 'CAMERA' | 'FILE';
export type EvidenceStatus = 'UPLOADED' | 'PROCESSING' | 'EXTRACTED' | 'FAILED' | 'REVIEWED';
export type EvidenceType = 'PAYMENT_RECEIPT';

export interface EvidenceUploadIntentRequest {
  readonly mime_type: string;
  readonly size_bytes: number;
  readonly capture_source: EvidenceCaptureSource;
}

export interface EvidenceUploadIntentResponse {
  readonly storage_key: string;
  readonly upload_url: string;
  readonly upload_fields?: Record<string, string>;
  readonly expires_at: string;
  readonly required_headers?: Record<string, string>;
}

export interface EvidenceFinalizeRequest {
  readonly storage_key: string;
  readonly sha256: string;
  readonly mime_type: string;
  readonly size_bytes: number;
  readonly evidence_type: 'PAYMENT_RECEIPT';
  readonly capture_source: EvidenceCaptureSource;
  readonly captured_at: string;
}

export interface PaymentEvidenceRead {
  readonly id: string;
  readonly business_id: string;
  readonly payment_id: string;
  readonly storage_key: string;
  readonly sha256: string;
  readonly mime_type: string;
  readonly size_bytes: number;
  readonly evidence_type: 'PAYMENT_RECEIPT';
  readonly capture_source: EvidenceCaptureSource;
  readonly status: EvidenceStatus;
  readonly captured_at: string;
  readonly created_at: string;
}

export type ExtractionStatus = 'PROCESSING' | 'EXTRACTED' | 'FAILED';

export interface DetectedFieldRead {
  readonly value: string;
  readonly confidence: number;
}

export interface NormalizedFieldsRead {
  readonly payment_method: DetectedFieldRead | null;
  readonly amount: DetectedFieldRead | null;
  readonly currency: DetectedFieldRead | null;
  readonly operation_code: DetectedFieldRead | null;
  readonly recipient: DetectedFieldRead | null;
  readonly occurred_at: DetectedFieldRead | null;
}

export interface EvidenceExtractionRead {
  readonly evidence_id: string;
  readonly status: ExtractionStatus;
  readonly engine: string;
  readonly engine_version: string;
  readonly fields: NormalizedFieldsRead;
  readonly overall_confidence: number | null;
  readonly error_code: string | null;
  readonly created_at: string;
  readonly completed_at: string | null;
}

export interface EvidenceViewIntentResponse {
  readonly read_url: string;
  readonly expires_at: string;
}

export type ReviewFieldSource = 'OCR' | 'HUMAN_REVIEW';

export interface EffectiveEvidenceFieldRead {
  readonly value: string | null;
  readonly source: ReviewFieldSource;
  readonly ocr_confidence: number | null;
}

export interface EffectiveEvidenceFieldsRead {
  readonly payment_method: EffectiveEvidenceFieldRead;
  readonly amount: EffectiveEvidenceFieldRead;
  readonly currency: EffectiveEvidenceFieldRead;
  readonly operation_code: EffectiveEvidenceFieldRead;
  readonly recipient: EffectiveEvidenceFieldRead;
  readonly occurred_at: EffectiveEvidenceFieldRead;
}

export type ReviewPaymentMethod = 'YAPE' | 'PLIN' | 'BANK_TRANSFER';

export interface PaymentDuplicateCandidateRead {
  readonly candidate_id: string;
  readonly related_payment_id: string;
  readonly signals: readonly string[];
  readonly detected_at: string;
  readonly status: string;
}

export interface EvidenceReviewCorrections {
  readonly payment_method?: ReviewPaymentMethod | null;
  readonly amount?: string | null;
  readonly currency?: 'PEN' | null;
  readonly operation_code?: string | null;
  readonly recipient?: string | null;
  readonly occurred_at?: string | null;
}

export interface EvidenceReviewCreateRequest {
  readonly corrections: EvidenceReviewCorrections;
  readonly reason: string;
}

export interface EvidenceReviewRead {
  readonly review_id: string;
  readonly evidence_id: string;
  readonly extraction_id: string;
  readonly revision: number;
  readonly corrections: EvidenceReviewCorrections;
  readonly effective_fields: EffectiveEvidenceFieldsRead;
  readonly reason: string;
  readonly reviewed_by_user_id: string;
  readonly created_at: string;
}

