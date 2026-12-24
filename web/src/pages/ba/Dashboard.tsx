import { CalendarClock, ChevronRight, ClipboardList, MapPin, ShoppingBag, Store, Wallet } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Badge, Button, Card, statusTone } from '../../components/ui';
import { useBA } from '../../lib/auth';
import { useBasket } from '../../lib/basket';
import { aed, dateOnly, dateTime, greeting } from '../../lib/format';

export default function Dashboard() {
  const { me, refresh } = useBA();
  const { count } = useBasket();
  const nav = useNavigate();
  useEffect(() => { refresh(); }, [refresh]);
  if (!me) return null;
  const { ba, period, current } = me;
  const status = current ? current.status : count > 0 ? 'In progress' : 'Not started';

  return (
    <div className="space-y-4">
      <div className="animate-fade-up">
        <p className="text-sm text-muted">{greeting()},</p>
        <h1 className="text-2xl font-bold">{ba.name.split(' ')[0]}</h1>
      </div>

      <Card className="space-y-2">
        <p className="font-semibold">{ba.name}</p>
        <p className="flex items-center gap-2 text-sm text-muted"><Store className="size-4" /> {ba.retailer}</p>
        <p className="flex items-center gap-2 text-sm text-muted"><MapPin className="size-4" /> {ba.store}</p>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Reporting month</p>
            <p className="text-lg font-bold">{period?.label ?? 'No active period'}</p>
          </div>
          <Badge tone={current ? statusTone(current.status) : count > 0 ? 'primary' : 'neutral'}>{status}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-primary-soft p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-primary"><Wallet className="size-4" /> Monthly FOC allowance</p>
            <p className="mt-1 text-xl font-bold text-primary">{aed(me.allowance, me.currency)}</p>
          </div>
          <div className="rounded-xl bg-canvas p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted"><CalendarClock className="size-4" /> Submission deadline</p>
            <p className="mt-1 text-base font-semibold">{period ? dateOnly(period.closingDate) : '—'}</p>
          </div>
        </div>

        {current ? (
          <Link to={`/history/${current.requestId}`} className="flex items-center justify-between rounded-xl border border-line p-3 hover:bg-canvas">
            <div>
              <p className="text-sm font-semibold">{current.requestId}</p>
              <p className="text-xs text-muted">Submitted {dateTime(current.submittedAt)} · {current.totalQty} item(s) · {aed(current.totalRrp)}</p>
            </div>
            <ChevronRight className="size-5 text-muted" />
          </Link>
        ) : null}

        {me.canStart ? (
          <Button block size="lg" onClick={() => nav('/products')}>
            <ShoppingBag className="size-5" /> {count > 0 ? 'Continue My FOC Selection' : 'Select My FOC Products'}
          </Button>
        ) : (
          <Alert tone={current ? 'success' : 'info'}>{me.startBlockedReason}</Alert>
        )}
      </Card>

      <Link to="/history" className="flex items-center justify-between rounded-2xl border border-line bg-white p-4 hover:bg-canvas">
        <span className="flex items-center gap-3 font-medium"><ClipboardList className="size-5 text-primary" /> Previous submissions</span>
        <ChevronRight className="size-5 text-muted" />
      </Link>
    </div>
  );
}
