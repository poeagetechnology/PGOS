import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { trackPageView } from './lib/firebase';
import { AppLayout } from './layout/AppLayout';
import { HomeRedirect, RequireAuth, RequirePerm } from './layout/guards';
import { AuditPage, TargetsPage, TeamPage } from './pages/AdminPages';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage } from './pages/AuthPages';
import { CustomerDetailPage, CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { LeadDetailPage } from './pages/LeadDetailPage';
import { LeadsPage } from './pages/LeadsPage';
import { PipelinePage } from './pages/PipelinePage';
import { PublicEnquiryPage } from './pages/PublicEnquiryPage';
import { CompaniesPage, GroupPage, SettingsPage } from './pages/SettingsPages';
import { InventoryPage, ProductsPage, PurchaseOrdersPage, SuppliersPage } from './pages/ErpCatalogPages';
import { ExpensesPage, FinancePage } from './pages/FinancePages';
import { BoardPage, BoardsPage } from './pages/BoardsPage';
import { CalendarPage } from './pages/CalendarPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { NotesPage } from './pages/NotesPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { InvoiceDetailPage, InvoiceEditPage, InvoicesPage, QuotationDetailPage, QuotationEditPage, QuotationsPage } from './pages/SalesDocsPages';

export function App() {
  const { pathname } = useLocation();
  useEffect(() => {
    trackPageView(pathname);
  }, [pathname]);
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/enquiry/:key" element={<PublicEnquiryPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<HomeRedirect />} />
          <Route path="dashboard" element={<RequirePerm perm="dashboard:read"><DashboardPage /></RequirePerm>} />
          <Route path="leads" element={<RequirePerm perm="lead:read"><LeadsPage /></RequirePerm>} />
          <Route path="leads/:id" element={<RequirePerm perm="lead:read"><LeadDetailPage /></RequirePerm>} />
          <Route path="customers" element={<RequirePerm perm="customer:read"><CustomersPage /></RequirePerm>} />
          <Route path="customers/:id" element={<RequirePerm perm="customer:read"><CustomerDetailPage /></RequirePerm>} />
          <Route path="pipeline" element={<RequirePerm perm="deal:read"><PipelinePage /></RequirePerm>} />
          <Route path="quotations" element={<RequirePerm perm="quotation:read"><QuotationsPage /></RequirePerm>} />
          <Route path="quotations/new" element={<RequirePerm perm="quotation:create"><QuotationEditPage /></RequirePerm>} />
          <Route path="quotations/:id" element={<RequirePerm perm="quotation:read"><QuotationDetailPage /></RequirePerm>} />
          <Route path="quotations/:id/edit" element={<RequirePerm perm="quotation:update"><QuotationEditPage /></RequirePerm>} />
          <Route path="invoices" element={<RequirePerm perm="invoice:read"><InvoicesPage /></RequirePerm>} />
          <Route path="invoices/new" element={<RequirePerm perm="invoice:create"><InvoiceEditPage /></RequirePerm>} />
          <Route path="invoices/:id" element={<RequirePerm perm="invoice:read"><InvoiceDetailPage /></RequirePerm>} />
          <Route path="invoices/:id/edit" element={<RequirePerm perm="invoice:update"><InvoiceEditPage /></RequirePerm>} />
          <Route path="products" element={<RequirePerm perm="product:read"><ProductsPage /></RequirePerm>} />
          <Route path="inventory" element={<RequirePerm perm="inventory:read"><InventoryPage /></RequirePerm>} />
          <Route path="purchasing" element={<RequirePerm perm="purchase:read"><PurchaseOrdersPage /></RequirePerm>} />
          <Route path="suppliers" element={<RequirePerm perm="supplier:read"><SuppliersPage /></RequirePerm>} />
          <Route path="expenses" element={<RequirePerm perm="expense:read"><ExpensesPage /></RequirePerm>} />
          <Route path="finance" element={<RequirePerm perm="finance:read"><FinancePage /></RequirePerm>} />
          <Route path="calendar" element={<RequirePerm perm="calendar:read"><CalendarPage /></RequirePerm>} />
          <Route path="notes" element={<RequirePerm perm="note:read"><NotesPage /></RequirePerm>} />
          <Route path="boards" element={<RequirePerm perm="board:read"><BoardsPage /></RequirePerm>} />
          <Route path="boards/:id" element={<RequirePerm perm="board:read"><BoardPage /></RequirePerm>} />
          <Route path="integrations" element={<RequirePerm perm="integration:read"><IntegrationsPage /></RequirePerm>} />
          <Route path="notifications" element={<RequirePerm perm=""><NotificationsPage /></RequirePerm>} />
          <Route path="targets" element={<RequirePerm perm="target:read"><TargetsPage /></RequirePerm>} />
          <Route path="team" element={<RequirePerm perm="user:read"><TeamPage /></RequirePerm>} />
          <Route path="audit" element={<RequirePerm perm="audit:read"><AuditPage /></RequirePerm>} />
          <Route path="settings" element={<RequirePerm perm="company:read"><SettingsPage /></RequirePerm>} />
          <Route path="group" element={<RequirePerm perm="group:read" org><GroupPage /></RequirePerm>} />
          <Route path="companies" element={<RequirePerm perm="company:read" org><CompaniesPage /></RequirePerm>} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
