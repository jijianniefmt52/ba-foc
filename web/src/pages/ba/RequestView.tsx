import { ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RequestDetail } from '../../../../shared/types';
import LinesList from '../../components/LinesList';
import { Alert, Badge, Card, Skeleton, statusTone } from '../../components/ui';
import { flowOk } from '../../lib/api';
import { aed, dateTime } from '../../lib/format';

export default function RequestView() {
  const { id = '' } = useParams();
  const [r, setR] = useState<RequestDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    flowOk<{ request: RequestDetail }>('request', { requestId: id }).then((x) => setR(x.request)).catch((e) => setError(e.message));
  }, [id]);

  return (
    <div className="space-y-4">
      <Link to="/history" className="inline-flex items-center gap-1 text-sm font-medium text-primary"><ArrowLeft className="size-4" /> My submissions</Link>
      {error && <Alert tone="danger">{error}</Alert>}
      {!r && !error && <Skeleton className="h-64" />}
      {r && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xl font-bold">{r.requestId}</h1>
            <Badge tone={statusTone(r.status)}>{r.status}</Badge>
          </div>
          <Card className="grid grid-cols-2 gap-y-1.5 text-sm">
            <span className="text-muted">Reporting month</span><span className="text-right">{r.periodLabel}</span>
            <span className="text-muted">Submitted</span><span className="text-right">{dateTime(r.submittedAt)}</span>
            <span className="text-muted">Retailer</span><span className="text-right">{r.retailer}</span>
            <span className="text-muted">Store</span><span className="text-right">{r.store}</span>
            <span className="text-muted">Allowance</span><span className="text-right">{aed(r.allowance)}</span>
            <span className="text-muted">Total RRP</span><span className="text-right font-bold">{aed(r.totalRrp)}</span>
          </Card>
          <Card>
            <h2 className="mb-1 font-semibold">Products ({r.totalQty})</h2>
            <LinesList lines={r.lines} />
          </Card>
          {r.remarks && <Card><p className="text-xs font-semibold uppercase text-muted">Your remarks</p><p className="mt-1 text-sm">{r.remarks}</p></Card>}
          <p className="text-center text-xs text-muted">This request is read-only. Contact your MIS administrator if a change is needed.</p>
        </>
      )}
    </div>
  );
}
