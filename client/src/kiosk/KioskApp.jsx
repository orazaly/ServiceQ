import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Login from '../admin/Login.jsx';
import PhoneStep from './PhoneStep.jsx';
import CustomerStep from './CustomerStep.jsx';
import VehicleStep from './VehicleStep.jsx';
import MenuStep from './MenuStep.jsx';
import ReviewStep from './ReviewStep.jsx';
import InspectionStep from './InspectionStep.jsx';
import SignoffStep from './SignoffStep.jsx';
import DoneScreen from './DoneScreen.jsx';

const emptyCustomer = { id: null, name: '', phone: '', email: '', hasMembership: false, vehicles: [] };

export default function KioskApp() {
  const [authed, setAuthed] = useState(null);
  const [step, setStep] = useState('phone');
  const [shopName, setShopName] = useState('YST Detailing');
  const [services, setServices] = useState([]);
  const [customer, setCustomer] = useState(emptyCustomer);
  const [existing, setExisting] = useState(false);
  const [vehicle, setVehicle] = useState({ makeModel: '', make: '', model: '', size: null });
  const [cart, setCart] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [ticket, setTicket] = useState(null);

  useEffect(() => { api('/api/admin/me').then((m) => setAuthed(!!m.loggedIn)).catch(() => setAuthed(false)); }, []);
  useEffect(() => { api('/api/config').then((c) => setShopName(c.shopName)).catch(() => {}); }, []);

  const loadServices = async () => { try { setServices(await api('/api/services')); } catch { /* retry via menu */ } };

  const reset = () => {
    setCustomer(emptyCustomer);
    setExisting(false);
    setVehicle({ makeModel: '', make: '', model: '', size: null });
    setCart([]);
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setInspectionNotes('');
    setTicket(null);
    setStep('phone');
  };

  if (authed === null) return null;
  if (!authed) return <div className="kiosk"><Login onSuccess={() => setAuthed(true)} /></div>;

  if (step === 'phone') {
    return (
      <PhoneStep
        shopName={shopName}
        onFound={(c) => { setCustomer({ ...emptyCustomer, ...c }); setExisting(true); setStep('customer'); }}
        onNew={(phone) => { setCustomer({ ...emptyCustomer, phone }); setExisting(false); setStep('customer'); }}
      />
    );
  }
  if (step === 'customer') {
    return (
      <CustomerStep
        customer={customer}
        existing={existing}
        setCustomer={setCustomer}
        onBack={reset}
        onPickVehicle={(v) => { setVehicle({ makeModel: v.makeModel, make: v.make || '', model: v.model || '', size: v.size }); loadServices(); setStep('menu'); }}
        onNewVehicle={() => { loadServices(); setStep('vehicle'); }}
      />
    );
  }
  if (step === 'vehicle') {
    return <VehicleStep vehicle={vehicle} setVehicle={setVehicle} onBack={() => setStep('customer')} onNext={() => setStep('menu')} />;
  }
  if (step === 'menu') {
    return <MenuStep services={services} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('customer')} onNext={() => setStep('review')} />;
  }
  if (step === 'review') {
    return <ReviewStep services={services} customer={customer} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('menu')} onNext={() => setStep('inspection')} />;
  }
  if (step === 'inspection') {
    return <InspectionStep photos={photos} setPhotos={setPhotos} notes={inspectionNotes} setNotes={setInspectionNotes} onBack={() => setStep('review')} onNext={() => setStep('signoff')} />;
  }
  if (step === 'signoff') {
    return <SignoffStep services={services} customer={customer} vehicle={vehicle} cart={cart} photos={photos} inspectionNotes={inspectionNotes} onBack={() => setStep('inspection')} onDone={(orderId) => { setTicket(orderId); setStep('done'); }} />;
  }
  return <DoneScreen ticket={ticket} onNew={reset} />;
}
