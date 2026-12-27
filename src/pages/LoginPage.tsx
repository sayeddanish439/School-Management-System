import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';

export function LoginPage() {
  const { signIn, error } = useAuth();

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-white dark:bg-slate-950">
      {/* Left: Editorial Form Panel */}
      <div className="flex flex-col justify-between p-8 sm:p-12 lg:p-16">
        <div className="flex items-center gap-3">
          <img
            src="/src/assets/images/school_crest_mark_1798353693828.jpg"
            alt="Oakridge Preparatory Academy crest"
            referrerPolicy="no-referrer"
            className="h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-800 bg-white object-cover"
          />
          <span className="font-semibold text-base tracking-tight text-slate-900 dark:text-slate-100">
            Oakridge Preparatory Academy
          </span>
        </div>

        <div className="max-w-md w-full mx-auto py-12">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Academic & Operations Portal
          </h1>
          <p className="mt-4 text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            Unified workspace for admissions, enrollment, attendance, timetables, grading,
            fee billing, library, transport, and family communication.
          </p>

          {error && (
            <div className="mt-6 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={signIn}
            className="mt-8 w-full inline-flex items-center justify-center gap-3 rounded-lg bg-slate-900 dark:bg-blue-600 px-5 py-3 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
              />
            </svg>
            Sign in with Google
          </button>

          <div className="mt-8 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-slate-400" />
            <p className="leading-relaxed">
              Access is enforced by server-verified identity tokens, database-backed role
              permissions, and strict school-level data isolation.
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Oakridge School Management System · PostgreSQL &amp; Drizzle ORM
        </p>
      </div>

      {/* Right: Campus Architectural Photograph */}
      <div className="relative hidden lg:block bg-slate-900 overflow-hidden">
        <img
          src="/src/assets/images/school_campus_hero_1798353694315.jpg"
          alt="Oakridge Preparatory Academy campus courtyard"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
        <div className="absolute bottom-10 left-10 right-10 text-white">
          <p className="text-sm font-medium text-slate-200">Integrity · Curiosity · Stewardship</p>
          <p className="mt-2 text-2xl font-semibold leading-snug max-w-md">
            Built for ten school roles with real academic and financial integrity.
          </p>
        </div>
      </div>
    </div>
  );
}
