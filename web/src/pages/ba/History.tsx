import { ChevronRight, ClipboardList } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { RequestSummary } from '../../../../shared/types';
import { Alert, Badge, EmptyState, Skeleton, statusTone } from '../../components/ui';
import { flowOk } from '../../lib/api';
import { aed, dateOnly } from '../../lib/format';

export default function History() {
  const [list, setList] = useState<RequestSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    flowOk<{ requests: RequestSummary[] }>('history').then((r) => setList(r.requests)).catch((e) => setError(e.message));
  }, []);

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">My submissions</h1>
      {error && <Alert tone="danger">{error}</Alert>}
      {!list && !error && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-20" />)}
      {list?.length === 0 && <EmptyState icon={<ClipboardList className="size-6" />} title="No submissions yet">Your monthly FOC requests will appear here.</EmptyState>}
      {list?.map((r) => (
        <Link key={r.requestId} to={`/history/${r.requestId}`} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4 hover:bg-canvas">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">{r.periodLabel}</p>
              <Badge tone={statusTone(r.status)}>{r.status}</Badge>
            </div>
            <p className="mt-1 text-xs text-muted">{r.requestId} · {dateOnly(r.submittedAt)}</p>
            <p className="mt-0.5 text-sm">{r.totalQty} item(s) · <span className="font-semibold">{aed(r.totalRrp)}</span></p>
          </div>
          <ChevronRight className="size-5 text-muted" />
        </Link>
      ))}
    </div>
  );
}
