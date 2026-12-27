import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext.tsx';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { Layout } from './components/Layout.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { AdmissionsPage } from './pages/AdmissionsPage.tsx';
import { StudentsPage } from './pages/StudentsPage.tsx';
import { AcademicsPage } from './pages/AcademicsPage.tsx';
import { TimetablePage } from './pages/TimetablePage.tsx';
import { AttendancePage } from './pages/AttendancePage.tsx';
import { ExamsPage } from './pages/ExamsPage.tsx';
import { FinancePage } from './pages/FinancePage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { TransportPage } from './pages/TransportPage.tsx';
import { HrPage } from './pages/HrPage.tsx';
import { InventoryPage } from './pages/InventoryPage.tsx';
import { CommunicationPage } from './pages/CommunicationPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { IntelligencePage } from './pages/IntelligencePage.tsx';

function AppRoutes() {
  const { firebaseUser, loading, profile, error, signOut } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading school workspace...
      </div>
    );
  }

  if (!firebaseUser) {
    return <LoginPage />;
  }

  if (error && !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Unable to load account</h1>
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button type="button" onClick={signOut} className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/admissions" element={<AdmissionsPage />} />
        <Route path="/students" element={<StudentsPage />} />
        <Route path="/academics" element={<AcademicsPage />} />
        <Route path="/timetable" element={<TimetablePage />} />
        <Route path="/attendance" element={<AttendancePage />} />
        <Route path="/exams" element={<ExamsPage />} />
        <Route path="/finance" element={<FinancePage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/transport" element={<TransportPage />} />
        <Route path="/hr" element={<HrPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/communication" element={<CommunicationPage />} />
        <Route path="/intelligence" element={<IntelligencePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
