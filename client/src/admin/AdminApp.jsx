import { Routes, Route } from 'react-router-dom';
import Login from './Login.jsx';
import AdminLayout from './AdminLayout.jsx';
import Queue from './Queue.jsx';
import OrderDetail from './OrderDetail.jsx';
import Customers from './Customers.jsx';
import CustomerDetail from './CustomerDetail.jsx';
import Services from './Services.jsx';
import Settings from './Settings.jsx';

export default function AdminApp() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route element={<AdminLayout />}>
        <Route index element={<Queue />} />
        <Route path="orders/:id" element={<OrderDetail />} />
        <Route path="customers" element={<Customers />} />
        <Route path="customers/new" element={<CustomerDetail isNew />} />
        <Route path="customers/:id" element={<CustomerDetail />} />
        <Route path="services" element={<Services />} />
        <Route path="settings" element={<Settings />} />
      </Route>
    </Routes>
  );
}
