import { Minus, Plus, Trash2 } from 'lucide-react';

export default function QtyStepper({ qty, max, onChange, label }: { qty: number; max: number; onChange: (q: number) => void; label: string }) {
  return (
    <div className="inline-flex items-center rounded-xl border border-primary/30 bg-white" role="group" aria-label={`Quantity for ${label}`}>
      <button onClick={() => onChange(qty - 1)} className="flex size-10 items-center justify-center text-primary" aria-label={qty === 1 ? `Remove ${label}` : 'Decrease quantity'}>
        {qty === 1 ? <Trash2 className="size-4" /> : <Minus className="size-4" />}
      </button>
      <span className="w-7 text-center font-semibold tabular-nums" aria-live="polite">{qty}</span>
      <button onClick={() => onChange(qty + 1)} disabled={qty >= max} className="flex size-10 items-center justify-center text-primary disabled:text-gray-300" aria-label="Increase quantity">
        <Plus className="size-4" />
      </button>
    </div>
  );
}
