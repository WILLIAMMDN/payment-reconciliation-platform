export interface BranchRead {
  readonly id: string;
  readonly business_id: string;
  readonly name: string;
  readonly address_text: string | null;
  readonly status: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface BranchCreate {
  readonly name: string;
  readonly address_text?: string | null;
}

export interface BranchUpdate {
  readonly name?: string;
  readonly address_text?: string | null;
}

export interface RegisterRead {
  readonly id: string;
  readonly business_id: string;
  readonly branch_id: string;
  readonly name: string;
  readonly code: string;
  readonly status: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface RegisterCreate {
  readonly branch_id: string;
  readonly name: string;
  readonly code: string;
}

export interface RegisterUpdate {
  readonly name?: string;
  readonly code?: string;
}
