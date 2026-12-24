import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Spinner } from './components/ui';
import { BAAuthProvider, useBA } from './lib/auth';
import { BasketProvider } from './lib/basket';
import BALayout from './components/BALayout';
import Login from './pages/ba/Login';
import Dashboard from './pages/ba/Dashboard';
import Products from './pages/ba/Products';
import Basket from './pages/ba/Basket';
import Review from './pages/ba/Review';
import Confirmation from './pages/ba/Confirmation';
import History from './pages/ba/History';
import RequestView from './pages/ba/RequestView';
import Profile from './pages/ba/Profile';

function RequireBA() {
  const { me } = useBA();
  if (me === undefined) return <Spinner label="Loading your FOC details…" />;
  if (!me) return <Navigate to="/login" replace />;
  return (
    <BasketProvider maxUnits={me.maxUnitsPerSku} allowance={me.allowance}>
      <BALayout>
        <Outlet />
      </BALayout>
    </BasketProvider>
  );
}

export default function App() {
  return (
    <BAAuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<RequireBA />}>
          <Route index element={<Dashboard />} />
          <Route path="products" element={<Products />} />
          <Route path="basket" element={<Basket />} />
          <Route path="review" element={<Review />} />
          <Route path="confirmation" element={<Confirmation />} />
          <Route path="history" element={<History />} />
          <Route path="history/:id" element={<RequestView />} />
          <Route path="profile" element={<Profile />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BAAuthProvider>
  );
}
