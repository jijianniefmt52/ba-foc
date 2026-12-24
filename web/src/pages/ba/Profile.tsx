import { LogOut, MapPin, Phone, Store, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '../../components/ui';
import { useBA } from '../../lib/auth';
import { useBasket } from '../../lib/basket';

export default function Profile() {
  const { me, logout } = useBA();
  const { clear } = useBasket();
  const nav = useNavigate();
  if (!me) return null;

  function doLogout() {
    clear();
    logout();
    nav('/login', { replace: true });
  }

  const rows = [
    { icon: UserRound, label: 'Name', value: me.ba.name },
    { icon: Phone, label: 'Mobile', value: me.ba.mobileMasked },
    { icon: Store, label: 'Retailer', value: me.ba.retailer },
    { icon: MapPin, label: 'Store', value: me.ba.store },
  ];
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Profile</h1>
      <Card className="divide-y divide-line p-0">
        {rows.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex items-center gap-3 p-4">
            <Icon className="size-5 text-primary" />
            <div>
              <p className="text-xs text-muted">{label}</p>
              <p className="font-medium">{value}</p>
            </div>
          </div>
        ))}
      </Card>
      <p className="px-1 text-xs text-muted">Your details are managed by the MIS team. Please contact your administrator if anything is incorrect.</p>
      <Button variant="secondary" block size="lg" onClick={doLogout}><LogOut className="size-5" /> Log out</Button>
    </div>
  );
}
