import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Login from '../admin/Login.jsx';
import AttractScreen from './AttractScreen.jsx';
import VehicleStep from './VehicleStep.jsx';
import MenuStep from './MenuStep.jsx';
import ReviewStep from './ReviewStep.jsx';
import DoneScreen from './DoneScreen.jsx';

export default function KioskApp() {
  const [step, setStep] = useState('attract');
  const [shopName, setShopName] = useState('YST Detailing');
  const [services, setServices] = useState([]);
  const [vehicle, setVehicle] = useState({ makeModel: '', size: null });
  const [cart, setCart] = useState([]);
  const [ticket, setTicket] = useState(null);
  const [authed, setAuthed] = useState(null); // null = checking

  useEffect(() => {
    api('/api/admin/me').then((m) => setAuthed(!!m.loggedIn)).catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    api('/api/config').then((c) => setShopName(c.shopName)).catch(() => {});
  }, []);

  const start = async () => {
    try { setServices(await api('/api/services')); } catch { /* shown empty; retry via attract */ }
    setStep('vehicle');
  };

  const reset = () => {
    setVehicle({ makeModel: '', size: null });
    setCart([]);
    setTicket(null);
    setStep('attract');
  };

  useEffect(() => {
    if (step !== 'done') return;
    const timer = setTimeout(reset, 15000);
    return () => clearTimeout(timer);
  }, [step]);

  if (authed === null) return null;
  if (!authed) return <div className="kiosk"><Login onSuccess={() => setAuthed(true)} /></div>;

  if (step === 'attract') return <AttractScreen shopName={shopName} onStart={start} />;
  if (step === 'vehicle') return <VehicleStep vehicle={vehicle} setVehicle={setVehicle} onBack={reset} onNext={() => setStep('menu')} />;
  if (step === 'menu') return <MenuStep services={services} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('vehicle')} onNext={() => setStep('review')} />;
  if (step === 'review') return <ReviewStep services={services} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('menu')} onDone={(orderId) => { setTicket(orderId); setStep('done'); }} />;
  return <DoneScreen ticket={ticket} onNew={reset} />;
}
