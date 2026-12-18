import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthContext } from "../contexts/authContext";
import { buildSignInRedirectUrl } from "@/lib/authRedirect";

const ProtectedRoute = () => {
  // Skip auth check during development so you can build pages without signing in.
  // import.meta.env.DEV is automatically `false` in production builds.
  // if (import.meta.env.DEV) return <Outlet />;

  const { authUser, isLoading } = useAuthContext();
  const location = useLocation();

  if (isLoading) return null; // or a loading spinner

  if (!authUser) {
    const intended = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={buildSignInRedirectUrl(intended)} replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
