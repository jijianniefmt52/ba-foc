import type { Hub } from './hub';

export interface Env {
  HUB: DurableObjectNamespace<Hub>;
  DATA_SOURCE?: string; // "powerautomate" (production) | "memory" (local sample data)
  APP_ENV?: string;
  PIN_PEPPER: string; // secret
  PA_FLOW_URL?: string; // secret
  PA_FLOW_KEY?: string; // secret
}
