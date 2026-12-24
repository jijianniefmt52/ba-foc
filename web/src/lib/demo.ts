// LOCAL DEMO ONLY (npm run dev without VITE_FLOW_URL). Runs the same Office Script logic in the browser
// against sample data. This module is never included in the production build.
import { handle, type Req } from '../../../powerautomate/src/core';
import { demoTables, MemoryTables } from '../../../powerautomate/src/memory';

const tables = new MemoryTables(demoTables(Date.now(), '4'));

export function demoCall(body: Record<string, unknown>) {
  return handle(body as unknown as Req, tables, { pepper: 'demo-pepper', sessionSecret: 'demo-secret', now: Date.now(), random: Math.random });
}
