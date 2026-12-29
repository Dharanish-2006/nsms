import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout } from "./components/Layout";
import { config } from "./config";
import { PageLoader } from "./components/PageState";
import { OnlineBanner } from "./components/OnlineBanner";
import { AuthProvider } from "./context/AuthContext";

const AuthPage = lazy(() => import("./pages/AuthPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const AlertsPage = lazy(() => import("./pages/AlertsPage"));
const ReportsPage = lazy(() => import("./pages/ReportsPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const AdminLayout = lazy(() =>
  import("./pages/admin/AdminLayout").then((m) => ({ default: m.AdminLayout })),
);
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const MillsPage = lazy(() => import("./pages/MillsPage"));
const AdminUsers = lazy(() => import("./pages/admin/AdminUsers"));
const AdminAreaOwners = lazy(() => import("./pages/admin/AdminAreaOwners"));
const AdminMills = lazy(() => import("./pages/admin/AdminMills"));
const AdminGateways = lazy(() => import("./pages/admin/AdminGateways"));
const AdminGatewayDetail = lazy(() => import("./pages/admin/AdminGatewayDetail"));
const AdminConnections = lazy(() => import("./pages/admin/AdminConnections"));
const AdminEnquiries = lazy(() => import("./pages/admin/AdminEnquiries"));
const AdminOrders = lazy(() => import("./pages/admin/AdminOrders"));
const PackagesPage = lazy(() => import("./pages/PackagesPage"));
const AdminAudit = lazy(() => import("./pages/admin/AdminAudit"));
const AdminProfile = lazy(() => import("./pages/admin/AdminProfile"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));
const PolicyPage = lazy(() => import("./pages/PolicyPage"));

export default function App() {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <OnlineBanner />
      <AuthProvider>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/register" element={<AuthPage mode="register" />} />
            <Route path="/privacy" element={<PolicyPage page="privacy" />} />
            <Route path="/delete-account" element={<PolicyPage page="delete" />} />
            {config.packagesEnabled && (
              <Route path="/packages" element={<PackagesPage />} />
            )}
            <Route path="admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboard />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="area-owners" element={<AdminAreaOwners />} />
              <Route path="mills" element={<AdminMills />} />
              <Route path="gateways" element={<AdminGateways />} />
              <Route path="gateways/:id" element={<AdminGatewayDetail />} />
              <Route path="connections" element={<AdminConnections />} />
              <Route path="enquiries" element={<AdminEnquiries />} />
              <Route path="orders" element={<AdminOrders />} />
              <Route path="audit" element={<AdminAudit />} />
              <Route path="profile" element={<AdminProfile />} />
              <Route path="*" element={<Navigate to="/admin" replace />} />
            </Route>
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="machines/*" element={<Navigate to="/" replace />} />
              <Route path="mills" element={<MillsPage />} />
              <Route path="alerts" element={<AlertsPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </Suspense>
      </AuthProvider>
    </ErrorBoundary>
  );
}
