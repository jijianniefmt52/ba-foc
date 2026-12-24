import { Pencil, RefreshCw, Send } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { RequestSummary, ValidationResponse } from '../../../../shared/types';
import { toneFor } from '../../components/BasketBar';
import LinesList from '../../components/LinesList';
import { Alert, Button, Card, Field, Modal, Skeleton, Textarea } from '../../components/ui';
import { flow, newIdempotencyKey } from '../../lib/api';
import { useBA } from '../../lib/auth';
import { useBasket } from '../../lib/basket';
import { aed } from '../../lib/format';

type ValidateResult = { ok: boolean; validation?: ValidationResponse; error?: string };
type SubmitResult = { ok: boolean; request?: RequestSummary; validation?: ValidationResponse; priceChanged?: boolean; error?: string };

export default function Review() {
  const { me, refresh } = useBA();
  const { items, count, clear } = useBasket();
  const nav = useNavigate();
  const [remarks, setRemarks] = useState('');
  const [validation, setValidation] = useState<ValidationResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const basketKey = JSON.stringify(items);
  // One key per basket content: retries of the same basket can never create two requests.
  const idemKey = useMemo(() => newIdempotencyKey(), [basketKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => Object.entries(items).map(([sku, qty]) => ({ sku, qty })), [items]);

  // The server (Office Script) decides whether this basket may be submitted.
  const check = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const r = await flow<ValidateResult>('validate', { lines });
      if (r.ok && r.validation) setValidation(r.validation);
      else setError(r.error ?? 'Could not check your basket.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  }, [lines]);

  useEffect(() => { if (count) check(); }, [check, count]);

  if (!me) return null;
  if (count === 0) return <Navigate to="/basket" replace />;

  async function submit() {
    if (inFlight.current || !validation) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await flow<SubmitResult>('submit', { lines, remarks, idempotencyKey: idemKey, expectedTotal: validation.totalRrp });
      if (r.ok && r.request) {
        clear();
        await refresh();
        nav('/confirmation', { replace: true, state: r.request });
        return;
      }
      setConfirm(false);
      if (r.validation) setValidation(r.validation);
      setError(r.priceChanged ? 'Product prices have been updated. Please review the new total before submitting.' : r.error ?? r.validation?.message ?? 'Your request could not be submitted.');
    } catch (e) {
      setConfirm(false);
      setError(`${(e as Error).message} Your request has NOT been submitted – your basket is saved.`);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const tone = validation ? toneFor(validation.status) : 'primary';
  const alertTone = tone === 'danger' ? 'danger' : tone === 'warning' ? 'warning' : tone === 'success' ? 'success' : 'info';
  const ready = !checking && !!validation?.canSubmit;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Review your FOC request</h1>

      <Card className="grid grid-cols-2 gap-y-1.5 text-sm">
        <span className="text-muted">BA name</span><span className="text-right font-medium">{me.ba.name}</span>
        <span className="text-muted">Retailer</span><span className="text-right font-medium">{me.ba.retailer}</span>
        <span className="text-muted">Store</span><span className="text-right font-medium">{me.ba.store}</span>
        <span className="text-muted">Reporting month</span><span className="text-right font-medium">{me.period?.label ?? '—'}</span>
      </Card>

      <Card>
        <h2 className="mb-1 font-semibold">Selected products</h2>
        {validation && !checking ? <LinesList lines={validation.lines} /> : <Skeleton className="h-24" />}
        <div className="mt-3 grid grid-cols-2 gap-y-1.5 border-t border-line pt-3 text-sm">
          <span className="text-muted">Total quantity</span><span className="text-right font-semibold">{validation?.totalQty ?? count}</span>
          <span className="text-muted">Combined RRP</span><span className="text-right text-base font-bold">{validation && !checking ? aed(validation.totalRrp) : '…'}</span>
          <span className="text-muted">Official allowance</span><span className="text-right font-semibold">{aed(me.allowance)}</span>
        </div>
      </Card>

      {checking && <Alert tone="info">Checking your selection…</Alert>}
      {!checking && validation && validation.status !== 'EMPTY' && <Alert tone={alertTone}>{validation.message}</Alert>}
      {!checking && validation?.lineErrors.map((e) => <Alert key={e.sku} tone="danger">{e.sku}: {e.message}</Alert>)}
      {error && (
        <Alert tone="danger">
          {error}{' '}
          {!validation && <button className="inline-flex items-center gap-1 font-semibold underline" onClick={check}><RefreshCw className="size-3.5" /> Retry</button>}
        </Alert>
      )}

      <Card>
        <Field label="Remarks (optional)" htmlFor="remarks" hint={`${remarks.length}/300`}>
          <Textarea id="remarks" maxLength={300} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Anything the MIS team should know" />
        </Field>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" onClick={() => nav('/basket')}><Pencil className="size-4" /> Edit selection</Button>
        <Button size="lg" disabled={!ready} loading={checking} onClick={() => setConfirm(true)}>{!checking && <Send className="size-4" />} Submit FOC request</Button>
      </div>

      <Modal
        open={confirm}
        onClose={() => !busy && setConfirm(false)}
        title="Submit your FOC request?"
        footer={<>
          <Button variant="ghost" onClick={() => setConfirm(false)} disabled={busy}>Cancel</Button>
          <Button onClick={submit} loading={busy}>{busy ? 'Submitting…' : 'Yes, submit'}</Button>
        </>}
      >
        <p className="text-sm text-muted">
          You are submitting <strong className="text-ink">{validation?.totalQty} item(s)</strong> with a combined RRP of{' '}
          <strong className="text-ink">{validation ? aed(validation.totalRrp) : ''}</strong> for {me.period?.label}. You cannot edit the request after submission.
        </p>
        {busy && <p className="mt-3 text-sm text-muted">Saving to the FOC register – this can take up to 15 seconds. Please keep this page open.</p>}
      </Modal>
    </div>
  );
}
