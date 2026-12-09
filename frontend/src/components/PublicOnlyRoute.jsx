import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function PublicOnlyRoute() {
  const { user, initializing } = useAuth();

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#FFFFFF] dark:bg-[#121319] flex items-center justify-center">
        <div className="h-8 w-8 rounded-full border-2 border-[#E8EAED] dark:border-[#2C2E38] border-t-[#4268C5] dark:border-t-[#B3C5FF] animate-spin" />
      </div>
    );
  }

  if (user) {
    return <Navigate to="/photos" replace />;
  }

  return <Outlet />;
}
