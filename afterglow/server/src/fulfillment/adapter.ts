/**
 * The fulfilment boundary. A provider prints a card and puts it in the post; Afterglow
 * only needs to ask what it costs, hand over two pieces of artwork, and follow up.
 * Different providers can serve different countries.
 */
import type { CostEstimate, OrderMode, OrderStatus, PostalAddress } from "../../../shared/types.ts";
import type { PrintSpec } from "../../../shared/postcard/specs.ts";

export interface Party {
  name: string;
  address: PostalAddress;
}

export interface SubmitRequest {
  /** Stable for one physical card. Sending it twice must never print twice. */
  idempotencyKey: string;
  description: string;
  to: Party;
  from: Party | null;
  front: Buffer; // JPEG, full bleed, at the spec's exact pixel size
  back: Buffer;
  spec: PrintSpec;
  metadata: Record<string, string>;
}

export interface SubmitResult {
  providerOrderId: string;
  status: OrderStatus;
  expectedDelivery: string | null;
  note?: string;
}

export interface StatusResult {
  status: OrderStatus;
  expectedDelivery?: string | null;
  note?: string;
}

/** A provider said no, or could not be reached. `retryable` decides whether the job tries again. */
export class ProviderError extends Error {
  retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

export interface Availability {
  ok: boolean;
  reason: string | null;
}

export interface FulfillmentAdapter {
  id: string;
  label: string;
  /** Does the provider guarantee that a repeated request with the same key is not printed twice? */
  idempotent: boolean;
  mode(): OrderMode;
  available(): Availability;
  /** Can this adapter mail to the country, given the household's return address? */
  supports(country: string, returnAddress: Party | null): Availability;
  specFor(country: string): PrintSpec;
  quote(country: string): CostEstimate;
  submit(req: SubmitRequest): Promise<SubmitResult>;
  status(providerOrderId: string, submittedAt: string | null): Promise<StatusResult>;
  cancel(providerOrderId: string): Promise<void>;
}
