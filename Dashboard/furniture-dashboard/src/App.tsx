import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation, type Location } from "react-router-dom";
import DashboardLayout from "./components/layout/DashboardLayout";
import Login from "./pages/Login";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import { AuthProvider } from "./context/AuthContext";

// Each page is downloaded when it is first opened.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Orders = lazy(() => import("./pages/Orders"));
const Products = lazy(() => import("./pages/Products"));
const ProductForm = lazy(() => import("./pages/ProductForm"));
const Customers = lazy(() => import("./pages/Customers"));
const Payments = lazy(() => import("./pages/Payments"));
const Shipments = lazy(() => import("./pages/Shipments"));
const Sales = lazy(() => import("./pages/Sales"));
const Reports = lazy(() => import("./pages/Reports"));
const PendingOrders = lazy(() => import("./pages/PendingOrders"));
const ProcessingOrders = lazy(() => import("./pages/ProcessingOrders"));
const Dispatched = lazy(() => import("./pages/Dispatched"));
const Delivered = lazy(() => import("./pages/Delivered"));
const Returns = lazy(() => import("./pages/Returns"));
const Refunds = lazy(() => import("./pages/Refunds"));
const Settings = lazy(() => import("./pages/Settings"));
const OrderDetails = lazy(() => import("./pages/OrderDetails"));
const People = lazy(() => import("./pages/People"));
const HRLeave = lazy(() => import("./pages/HRLeave"));
const WebsiteControl = lazy(() => import("./pages/WebsiteControl"));
const OffersPromotions = lazy(() => import("./pages/OfferPromotions"));
const CustomSizeRequests = lazy(() => import("./pages/CustomSizeRequests"));
const MediaLibrary = lazy(() => import("./pages/MediaLibrary"));

function AppRoutes() {
  const location = useLocation();
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation;

  return (
    <>
      <Routes location={backgroundLocation || location}>
        <Route path="/login" element={<Login />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<DashboardLayout />}>
            <Route path="/people" element={<People />} />
            <Route path="/people/staff" element={<People title="Staff Management" staffView />} />
            <Route path="/hr-leave" element={<HRLeave />} />
            <Route path="/" element={<Dashboard />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/custom-size-requests" element={<CustomSizeRequests />} />
            <Route path="/products" element={<Products />} />
            <Route path="/categories" element={<Navigate to="/website-control?module=categories" replace />} />
            <Route path="/products/new" element={<ProductForm />} />
            <Route path="/products/:id" element={<ProductForm />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/refunds" element={<Refunds />} />
            <Route path="/shipments" element={<Shipments />} />
            <Route path="/sales" element={<Sales />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/orders/pending" element={<PendingOrders />} />
            <Route path="/orders/processing" element={<ProcessingOrders />} />
            <Route path="/orders/dispatched" element={<Dispatched />} />
            <Route path="/orders/delivered" element={<Delivered />} />
            <Route path="/orders/returns" element={<Returns />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/orders/:id" element={<OrderDetails />} />
            <Route path="/website-control" element={<WebsiteControl />} />
            <Route path="/media-library" element={<MediaLibrary />} />
            <Route path="/offers-promotions" element={<OffersPromotions />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Routes>

      {backgroundLocation && (
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/products/new" element={<Suspense fallback={null}><ProductForm drawer /></Suspense>} />
            <Route path="/products/:id" element={<Suspense fallback={null}><ProductForm drawer /></Suspense>} />
          </Route>
        </Routes>
      )}
    </>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
