import { Routes, Route } from 'react-router-dom';
import KioskApp from './kiosk/KioskApp.jsx';
import AdminApp from './admin/AdminApp.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<KioskApp />} />
      <Route path="/admin/*" element={<AdminApp />} />
    </Routes>
  );
}
