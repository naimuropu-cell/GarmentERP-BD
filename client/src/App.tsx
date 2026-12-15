import React, { useState, useEffect } from 'react';
import { Navbar } from './components/layout/Navbar';
import { Sidebar } from './components/layout/Sidebar';
import { LoginView } from './modules/auth/LoginView';
import { OrganizationView } from './modules/organization/OrganizationView';
import { RbacMatrixView } from './modules/rbac/RbacMatrixView';
import { AuditView } from './modules/audit/AuditView';
import { OverviewDashboard } from './modules/dashboard/OverviewDashboard';
import { BuyerView } from './modules/merchandising/BuyerView';
import { StyleTechPackView } from './modules/merchandising/StyleTechPackView';
import { PurchaseOrderView } from './modules/merchandising/PurchaseOrderView';
import { CostingView } from './modules/merchandising/CostingView';
import { SupplierView } from './modules/supplychain/SupplierView';
import { ProcurementView } from './modules/supplychain/ProcurementView';
import { InventoryView } from './modules/supplychain/InventoryView';
import { CuttingView } from './modules/production/CuttingView';
import { SewingView } from './modules/production/SewingView';
import { FinishingPackingView } from './modules/production/FinishingPackingView';
import { FabricInspectionView } from './modules/qa/FabricInspectionView';
import { InlineQualityView } from './modules/qa/InlineQualityView';
import { ReworkCapaView } from './modules/qa/ReworkCapaView';
import { AqlSamplingView } from './modules/qa/AqlSamplingView';
import { ShipmentView } from './modules/shipment/ShipmentView';
import { OperationsView } from './modules/operations/OperationsView';
import { AnalyticsView } from './modules/analytics/AnalyticsView';
import { api, DEMO_PROFILES } from './services/api';
import { SystemRoleCode, User } from './types';
import { ToastProvider } from './context/ToastContext';
import { LanguageProvider } from './context/LanguageContext';

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [currentTab, setCurrentTab] = useState<string>('overview');
  const [currentSubTab, setCurrentSubTab] = useState<string | undefined>(undefined);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [selectedFactoryId, setSelectedFactoryId] = useState('');
  const [loading, setLoading] = useState(true);

  const handleSelectTab = (tabId: string, subTab?: string) => {
    setCurrentTab(tabId);
    setCurrentSubTab(subTab);
  };

  useEffect(() => {
    document.getElementById('workspace-content')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [currentTab, currentSubTab]);

  const handleLogin = (user: User) => {
    setCurrentUser(user);
    setSelectedFactoryId(user.factories[0]?.id ?? '');
  };

  useEffect(() => {
    const initSession = async () => {
      if (api.getToken()) {
        const session = await api.getMe();
        if (session.success && session.data) handleLogin(session.data);
        else api.setToken(null);
      }
      setLoading(false);
    };

    void initSession();
  }, []);

  const handleLogout = () => {
    api.setToken(null);
    setCurrentUser(null);
    setCurrentTab('overview');
    setCurrentSubTab(undefined);
  };

  const handleSwitchRole = async (roleCode: SystemRoleCode) => {
    if (!import.meta.env.DEV) return;
    const profile = DEMO_PROFILES[roleCode];
    const response = await api.login(profile.email, profile.pass);
    if (response.success && response.data) {
      handleLogin(response.data.user);
      setCurrentTab('overview');
      setCurrentSubTab(undefined);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-mono text-slate-400">Loading GarmentERP BD Architecture...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <LanguageProvider><LoginView onLoginSuccess={handleLogin} /></LanguageProvider>;
  }

  const selectedFactoryName = currentUser.factories.find(factory => factory.id === selectedFactoryId)?.name;

  return (
    <LanguageProvider>
      <ToastProvider>
        <div className="flex min-h-screen flex-col bg-[var(--work-background)] text-slate-900 lg:h-dvh">
          <a href="#workspace-content" className="sr-only z-50 rounded bg-white p-2 focus:not-sr-only focus:absolute focus:m-2">Skip to content</a>
          {/* Top Navbar */}
          <Navbar
            user={currentUser}
            currentTab={currentTab}
            currentSubTab={currentSubTab}
            onSelectTab={handleSelectTab}
            onLogout={handleLogout}
            onSwitchRole={import.meta.env.DEV ? handleSwitchRole : undefined}
            selectedFactory={selectedFactoryId}
            onSelectFactory={(id) => setSelectedFactoryId(id)}
          />

          <div className="flex min-w-0 flex-1 lg:min-h-0">
            <div className="hidden shrink-0 lg:flex">
              <Sidebar
                currentTab={currentTab}
                currentSubTab={currentSubTab}
                onSelectTab={handleSelectTab}
                user={currentUser}
                isCollapsed={isSidebarCollapsed}
                onToggleCollapse={() => setIsSidebarCollapsed(prev => !prev)}
              />
            </div>

            <main id="workspace-content" tabIndex={-1} className="min-w-0 flex-1 overflow-x-auto pb-10 lg:overflow-y-auto">
              {currentTab === 'overview' && (
                <OverviewDashboard key={selectedFactoryId} factoryId={selectedFactoryId} factoryName={selectedFactoryName} onNavigate={(tab, sub) => handleSelectTab(tab, sub)} />
              )}

              {currentTab === 'organization' && (
                <OrganizationView selectedFactoryId={selectedFactoryId} />
              )}

              {currentTab === 'rbac' && (
                <RbacMatrixView
                  currentUser={currentUser}
                  onSimulateRole={(code) => handleSwitchRole(code)}
                />
              )}

              {currentTab === 'audit' && (
                <AuditView />
              )}

              {currentTab === 'buyers' && (
                <BuyerView />
              )}

              {currentTab === 'styles' && (
                <StyleTechPackView />
              )}

              {currentTab === 'orders' && (
                <PurchaseOrderView key={selectedFactoryId} factoryId={selectedFactoryId} factoryName={selectedFactoryName}
                  canManageOrders={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('orders:manage')}
                  canReserveMaterials={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('inventory:manage')}
                  canMoveMaterials={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('inventory:issue')} />
              )}

              {currentTab === 'costing' && (
                <CostingView user={currentUser} />
              )}

              {currentTab === 'suppliers' && (
                <SupplierView />
              )}

              {currentTab === 'procurement' && (
                <ProcurementView />
              )}

              {currentTab === 'warehouse' && (
                <InventoryView />
              )}

              {currentTab === 'cutting' && (
                <CuttingView key={selectedFactoryId} factoryId={selectedFactoryId}
                  canCut={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('production:cutting')} />
              )}

              {currentTab === 'sewing' && (
                <SewingView key={selectedFactoryId} factoryId={selectedFactoryId}
                  canSew={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('production:sewing')} />
              )}

              {currentTab === 'finishing' && (
                <FinishingPackingView key={selectedFactoryId} factoryId={selectedFactoryId}
                  canFinish={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('production:finishing')}
                  canPack={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('production:packing')} />
              )}

              {currentTab === 'fabric-qc' && (
                <FabricInspectionView factoryId={selectedFactoryId} key={selectedFactoryId}
                  canInspect={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('qc:inspect')} />
              )}

              {currentTab === 'sewing-qc' && (
                <InlineQualityView factoryId={selectedFactoryId} key={selectedFactoryId}
                  canInspect={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('qc:inspect')} />
              )}

              {currentTab === 'rework-capa' && (
                <ReworkCapaView factoryId={selectedFactoryId} key={selectedFactoryId}
                  canRework={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('qc:rework_manage')}
                  canManageCapa={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('qc:capa_manage')} />
              )}

              {currentTab === 'aql-audit' && (
                <AqlSamplingView factoryId={selectedFactoryId} key={selectedFactoryId}
                  canApprove={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('qc:aql_approve')} />
              )}

              {currentTab === 'shipment' && (
                <ShipmentView signatory={currentUser.role.code === 'SUPER_ADMIN' || currentUser.role.permissions.includes('shipment:approve') ? currentUser.fullName : undefined}
                  key={currentSubTab || 'shipments'} 
                  initialSubTab={(currentSubTab as any) || 'shipments'} 
                />
              )}

              {['hr', 'maintenance', 'finance', 'compliance', 'operations'].includes(currentTab) && (
                <OperationsView 
                  key={`${currentTab}-${currentSubTab || ''}`} 
                  initialSubTab={currentTab === 'operations' ? (currentSubTab as any || 'hr') : (currentTab as any)} 
                />
              )}

              {currentTab === 'analytics' && (
                <AnalyticsView 
                  key={currentSubTab || 'traceability'} 
                  initialSubTab={(currentSubTab as any) || 'traceability'} 
                />
              )}
            </main>
          </div>
        </div>
      </ToastProvider>
    </LanguageProvider>
  );
};
