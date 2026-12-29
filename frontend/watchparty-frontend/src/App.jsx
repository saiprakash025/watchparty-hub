import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import JoinPage from './pages/JoinPage';
import WakeNotice from './WakeNotice';
import RoomPage from './pages/RoomPage';

function PrivateRoute({ children }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (user) return children;
  // Remember where the visitor was going, for after login.
  if (pathname !== '/') sessionStorage.setItem('wph_next', pathname);
  return <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <WakeNotice />
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
          <Route path="/join/:code" element={<PrivateRoute><JoinPage /></PrivateRoute>} />
          <Route path="/rooms/:id" element={<PrivateRoute><RoomPage /></PrivateRoute>} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}
