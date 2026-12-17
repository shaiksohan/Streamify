import { Navigate } from 'react-router-dom';
import { useStreamify } from '../App';
import Loader from './Loader';

const ProtectedRoute = ({ children, adminOnly = false }) => {
  const { user, loading } = useStreamify();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#07070b]">
        <Loader />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/" replace />;
  }

  if (adminOnly && user.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return children;
};

export default ProtectedRoute;
