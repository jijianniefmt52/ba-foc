import { Eye, EyeOff, Headset, LogIn } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Alert, Button, Field, Input, Logo } from '../../components/ui';
import { useBA } from '../../lib/auth';

export default function Login() {
  const { me, login } = useBA();
  const nav = useNavigate();
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [help, setHelp] = useState(false);

  if (me) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const digits = mobile.replace(/\D/g, '');
    if (digits.length < 9) return setError('Please enter your registered mobile number.');
    if (!/^\d{4,8}$/.test(pin)) return setError('Please enter your PIN (numbers only).');
    setBusy(true);
    try {
      await login(mobile, pin);
      nav('/', { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo variant="full" size={128} />
          <h1 className="mt-5 text-2xl font-bold text-primary">BA Monthly FOC</h1>
          <p className="text-sm text-muted">Forever Makeup Trading LLC</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-sm" noValidate>
          <Field label="Mobile number" htmlFor="mobile">
            <Input id="mobile" inputMode="tel" autoComplete="tel" placeholder="05X XXX XXXX" value={mobile} onChange={(e) => setMobile(e.target.value)} maxLength={20} />
          </Field>
          <Field label="PIN" htmlFor="pin">
            <div className="relative">
              <Input
                id="pin"
                type={show ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="current-password"
                placeholder="••••••"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                className="pr-12 tracking-widest"
              />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-muted" aria-label={show ? 'Hide PIN' : 'Show PIN'}>
                {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
              </button>
            </div>
          </Field>
          {error && <Alert tone="danger">{error}</Alert>}
          <Button type="submit" block size="lg" loading={busy}>
            {!busy && <LogIn className="size-5" />} Log in
          </Button>
        </form>
        <div className="mt-6 text-center">
          <button onClick={() => setHelp((h) => !h)} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary">
            <Headset className="size-4" /> Need help? Contact administrator
          </button>
          {help && (
            <p className="mt-2 text-sm text-muted">
              Forgot your PIN or can’t log in? Please contact your MIS administrator or supervisor. Accounts are created centrally – there is no self-registration.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
