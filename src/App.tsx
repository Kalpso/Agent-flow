import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { DemoBanner } from './components/DemoBanner.tsx';
import { Navigation } from './components/Navigation.tsx';
import { LandingPage } from './views/LandingPage.tsx';
import { LoginPage } from './views/LoginPage.tsx';
import { AgentDashboard } from './views/agent/AgentDashboard.tsx';
import { RegisterCustomer } from './views/agent/RegisterCustomer.tsx';
import { RegistrationHistory } from './views/agent/RegistrationHistory.tsx';
import { RegistrationResultModal } from './views/agent/RegistrationResultModal.tsx';
import { AgentProfile } from './views/agent/AgentProfile.tsx';
import { AgentNotifications } from './views/agent/AgentNotifications.tsx';
import { AdminOverview } from './views/admin/AdminOverview.tsx';
import { TransactionsMonitoring } from './views/admin/TransactionsMonitoring.tsx';
import { AgentManagement } from './views/admin/AgentManagement.tsx';
import { ProviderManagement } from './views/admin/ProviderManagement.tsx';
import { ReportsAnalytics } from './views/admin/ReportsAnalytics.tsx';
import { AuditLogsViewer } from './views/admin/AuditLogsViewer.tsx';
import { SecurityPrivacy } from './views/admin/SecurityPrivacy.tsx';
import { SystemSettings } from './views/admin/SystemSettings.tsx';
import { SystemTestRunner } from './views/admin/SystemTestRunner.tsx';
import { ShieldAlert, ArrowLeft } from 'lucide-react';

function AppContent() {
  const { user, loading } = useAuth();
  const [currentRoute, setCurrentRoute] = useState<string>('');
  const [isLoginView, setIsLoginView] = useState<boolean>(false);
  const [activeModalRegId, setActiveModalRegId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-xs text-slate-500">
        Initializing AGENTFLOW Intelligence Engine...
      </div>
    );
  }

  // Not authenticated
  if (!user) {
    return (
      <>
        <DemoBanner />
        {isLoginView ? (
          <LoginPage
            onBackToLanding={() => setIsLoginView(false)}
            onSuccess={() => {
              setIsLoginView(false);
            }}
          />
        ) : (
          <LandingPage onLoginClick={() => setIsLoginView(true)} />
        )}
      </>
    );
  }

  // Default routes based on role
  const isAgent = user.role === 'AGENT';
  const effectiveRoute = currentRoute || (isAgent ? '/app/dashboard' : '/admin/overview');

  // Check 403 Forbidden per Section 10
  const isUnauthorized =
    (isAgent && effectiveRoute.startsWith('/admin')) ||
    (!isAgent && effectiveRoute.startsWith('/app/register'));

  const navigate = (route: string) => {
    setCurrentRoute(route);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      <DemoBanner />
      <Navigation currentRoute={effectiveRoute} navigate={navigate} />

      <main className="flex-1 pb-16 md:pb-8">
        {isUnauthorized ? (
          <div className="p-8 max-w-lg mx-auto text-center space-y-4 my-16 bg-white border border-rose-200 rounded-xl shadow-xs">
            <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-semibold text-slate-900 tracking-tight">403 - Access Forbidden</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your assigned role (<span className="text-rose-600 font-semibold">{user.role}</span>) does not have authorization to access this operational route under the AGENTFLOW security policy.
            </p>
            <div className="pt-2">
              <button
                onClick={() => navigate(isAgent ? '/app/dashboard' : '/admin/overview')}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-xs"
              >
                Return to Safe Dashboard
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Agent Routes */}
            {effectiveRoute === '/app/dashboard' && (
              <AgentDashboard
                onQuickRegister={() => navigate('/app/register')}
                onViewHistory={() => navigate('/app/registrations')}
                onSelectRegistration={id => setActiveModalRegId(id)}
              />
            )}

            {effectiveRoute === '/app/register' && (
              <RegisterCustomer
                onSuccess={id => {
                  setActiveModalRegId(id);
                }}
                onCancel={() => navigate('/app/dashboard')}
                onSelectRecent={id => setActiveModalRegId(id)}
              />
            )}

            {effectiveRoute === '/app/registrations' && <RegistrationHistory />}
            {effectiveRoute === '/app/notifications' && <AgentNotifications />}
            {effectiveRoute === '/app/profile' && <AgentProfile />}

            {/* Admin Routes */}
            {effectiveRoute === '/admin/overview' && <AdminOverview onNavigate={navigate} />}
            {effectiveRoute === '/admin/transactions' && <TransactionsMonitoring />}
            {effectiveRoute === '/admin/agents' && <AgentManagement />}
            {effectiveRoute === '/admin/providers' && <ProviderManagement />}
            {effectiveRoute === '/admin/reports' && <ReportsAnalytics />}
            {effectiveRoute === '/admin/audit-logs' && <AuditLogsViewer />}
            {effectiveRoute === '/admin/security' && <SecurityPrivacy />}
            {effectiveRoute === '/admin/settings' && <SystemSettings />}
            {effectiveRoute === '/admin/tests' && <SystemTestRunner />}
          </>
        )}
      </main>

      {/* Result Modal popup when a registration is submitted or opened */}
      {activeModalRegId && (
        <RegistrationResultModal
          registrationId={activeModalRegId}
          onClose={() => setActiveModalRegId(null)}
          onRegisterAnother={() => {
            setActiveModalRegId(null);
            navigate('/app/register');
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
