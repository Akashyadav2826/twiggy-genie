import type { TrustAssessment, TrustErrorCode } from '../shared/trustshield.js';

export class TrustShieldError extends Error {
  public readonly statusCode: number;
  public readonly code: TrustErrorCode;
  public readonly reason?: string;
  public readonly cartChanged?: boolean;
  public readonly nextAction?: string;
  public readonly assessment?: TrustAssessment;
  public readonly details?: Record<string, unknown>;

  constructor(params: {
    statusCode: number;
    code: TrustErrorCode;
    message: string;
    reason?: string;
    cartChanged?: boolean;
    nextAction?: string;
    assessment?: TrustAssessment;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = 'TrustShieldError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.reason = params.reason;
    this.cartChanged = params.cartChanged;
    this.nextAction = params.nextAction;
    this.assessment = params.assessment;
    this.details = params.details;
  }

  toResponseBody(correlationId?: string) {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.reason ? { reason: this.reason } : {}),
        ...(typeof this.cartChanged === 'boolean' ? { cartChanged: this.cartChanged } : {}),
        ...(this.nextAction ? { nextAction: this.nextAction } : {}),
        ...(this.assessment ? { assessment: this.assessment } : {}),
        ...(this.details ? { details: this.details } : {}),
        ...(correlationId ? { correlationId } : {}),
      },
    };
  }
}

export function isTrustShieldError(err: unknown): err is TrustShieldError {
  return err instanceof TrustShieldError;
}
