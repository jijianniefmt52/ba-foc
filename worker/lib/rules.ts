// Monthly FOC business rule. This module runs ONLY on the server.
// The browser receives the BA-facing status and message, never the tolerance or the internal maximum.

import type { BAValidationStatus } from '../../shared/types';
import { fmtAed } from './money';

export type InternalStatus = 'Empty Request' | 'Below Allowance' | 'Accepted' | 'Requires Verification' | 'Exceeds Limit';

export interface RuleResult {
  status: Exclude<BAValidationStatus, 'UNAVAILABLE'>;
  internal: InternalStatus;
  canSubmit: boolean;
  message: string;
  remaining: number;
  excess: number;
}

export const MESSAGES = {
  EMPTY: 'Please select at least one product to continue.',
  READY: 'Your FOC request is ready to submit.',
  OVER_REVIEW: 'Your selected products exceed your monthly FOC allowance. Please review your selection before submitting.',
  OVER_BLOCK: 'Your FOC allowance has been exceeded. Please remove one or more products to continue.',
  below: (remaining: number) =>
    `You have AED ${fmtAed(remaining)} of unused FOC allowance. You may continue or submit your request.`,
} as const;

/**
 * @param totalFils      combined RRP of the basket (fils)
 * @param allowanceFils  official allowance for this BA (fils)
 * @param toleranceFils  confidential internal tolerance (fils, >= 0)
 */
export function evaluateBasket(totalFils: number, allowanceFils: number, toleranceFils: number): RuleResult {
  const tolerance = Math.max(0, Math.round(toleranceFils));
  const allowance = Math.max(0, Math.round(allowanceFils));
  const total = Math.round(totalFils);
  const remaining = Math.max(0, allowance - total);
  const excess = Math.max(0, total - allowance);

  if (total <= 0) {
    return { status: 'EMPTY', internal: 'Empty Request', canSubmit: false, message: MESSAGES.EMPTY, remaining, excess };
  }
  if (total < allowance) {
    return { status: 'BELOW', internal: 'Below Allowance', canSubmit: true, message: MESSAGES.below(remaining), remaining, excess };
  }
  if (total === allowance) {
    return { status: 'READY', internal: 'Accepted', canSubmit: true, message: MESSAGES.READY, remaining, excess };
  }
  if (total <= allowance + tolerance) {
    return { status: 'OVER_REVIEW', internal: 'Requires Verification', canSubmit: true, message: MESSAGES.OVER_REVIEW, remaining, excess };
  }
  return { status: 'OVER_BLOCK', internal: 'Exceeds Limit', canSubmit: false, message: MESSAGES.OVER_BLOCK, remaining, excess };
}
