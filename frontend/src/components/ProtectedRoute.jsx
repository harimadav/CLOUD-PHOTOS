import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function ProtectedRoute() {
  const { user, initializing } = useAuth();
  const location = useLocation();

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#FFFFFF] dark:bg-[#121319] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 rounded-full border-2 border-[#E8EAED] dark:border-[#2C2E38] border-t-[#4268C5] dark:border-t-[#B3C5FF] animate-spin" />
          <p className="text-sm text-[#5F6368] dark:text-[#A1A3B2]">Loading CLOUD PHOTOS...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
}
