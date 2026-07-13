import { Routes, Route } from 'react-router-dom';
import Login from './Login.jsx';
import AdminLayout from './AdminLayout.jsx';
import Queue from './Queue.jsx';
import OrderDetail from './OrderDetail.jsx';

export default function AdminApp() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route element={<AdminLayout />}>
        <Route index element={<Queue />} />
        <Route path="orders/:id" element={<OrderDetail />} />
      </Route>
    </Routes>
  );
}
