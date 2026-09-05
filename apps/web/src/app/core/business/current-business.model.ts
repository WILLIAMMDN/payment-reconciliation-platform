/**
 * Current business domain model corresponding to GET /api/v1/businesses/current.
 */
export interface CurrentBusiness {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly timezone: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Wire response format from the backend FastAPI endpoint.
 */
export interface CurrentBusinessResponse {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly timezone: string;
  readonly created_at: string;
  readonly updated_at: string;
}
