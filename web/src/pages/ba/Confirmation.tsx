import { CheckCircle2 } from 'lucide-react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { RequestSummary } from '../../../../shared/types';
import { Badge, Button, Card, statusTone } from '../../components/ui';
import { aed, dateTime } from '../../lib/format';

export default function Confirmation() {
  const req = useLocation().state as RequestSummary | null;
  const nav = useNavigate();
  if (!req) return <Navigate to="/" replace />;
  return (
    <div className="animate-fade-up space-y-5 pt-4 text-center">
      <div className="mx-auto flex size-20 items-center justify-center rounded-full bg-green-50 text-success">
        <CheckCircle2 className="size-12" />
      </div>
      <div>
        <h1 className="text-2xl font-bold">Request submitted</h1>
        <p className="text-sm text-muted">Your FOC request has been saved successfully.</p>
      </div>
      <Card className="grid grid-cols-2 gap-y-2 text-left text-sm">
        <span className="text-muted">Request ID</span><span className="text-right font-bold">{req.requestId}</span>
        <span className="text-muted">Submitted</span><span className="text-right">{dateTime(req.submittedAt)}</span>
        <span className="text-muted">Reporting month</span><span className="text-right">{req.periodLabel}</span>
        <span className="text-muted">Total quantity</span><span className="text-right">{req.totalQty}</span>
        <span className="text-muted">Total RRP</span><span className="text-right font-semibold">{aed(req.totalRrp)}</span>
        <span className="text-muted">Status</span><span className="text-right"><Badge tone={statusTone(req.status)}>{req.status}</Badge></span>
      </Card>
      <div className="grid gap-3">
        <Button size="lg" onClick={() => nav(`/history/${req.requestId}`)}>View request</Button>
        <Button size="lg" variant="secondary" onClick={() => nav('/')}>Return to dashboard</Button>
      </div>
    </div>
  );
}
