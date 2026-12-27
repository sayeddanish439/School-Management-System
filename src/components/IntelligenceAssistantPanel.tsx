import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ExternalLink, Send, X } from 'lucide-react';
import { formatMoney, type RoleKey } from '../shared/types.ts';

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: 'en' | 'ur';
  providerUsed?: 'ollama' | 'gemini' | 'fallback';
  modelName?: string;
  providerNotice?: string | null;
  sources?: string[];
  reportLinks?: Array<{ label: string; path: string }>;
  dateRange?: { startDate: string | null; endDate: string | null };
  recordCount?: number;
  notes?: string[];
  insufficientData?: boolean;
  promptInjectionBlocked?: boolean;
}

export interface DraftItem {
  id: number;
  studentName: string | null;
  admissionNo: string | null;
  invoiceNo: string | null;
  balanceCents: number | null;
  channel: string;
  language: string;
  subject: string;
  body: string;
  status: string;
  createdAt: string;
}

function getSuggestedQuestions(role: RoleKey, language: 'en' | 'ur'): string[] {
  if (language === 'ur') {
    if (role === 'accountant') {
      return [
        'کس جماعت نے سب سے زیادہ اور سب سے کم فیس وصول کی؟',
        'کل واجب الادا اور تاخیر شدہ فیس کتنی ہے؟',
        'کیا فیس وصولی کا اندازہ دستیاب ہے؟',
      ];
    }
    if (role === 'teacher') {
      return [
        'میری جماعتوں کی اوسط کارکردگی اور دہرائی کے موضوعات کیا ہیں؟',
        'حاضری میں بار بار غیر حاضر ہونے والے طلبہ کون ہیں؟',
      ];
    }
    if (role === 'parent' || role === 'student') {
      return ['میرے امتحانی نتائج کا خلاصہ کیا ہے؟', 'میری حاضری کی شرح کیا ہے؟'];
    }
    return [
      'فیس وصولی، بقایا اور تاخیر شدہ رسیدوں کا خلاصہ دیں۔',
      'کن طلبہ کو تعلیمی مدد اور دہرائی کی ضرورت ہے؟',
      'کن سیکشنز کی حاضری کی انٹری نامکمل ہے؟',
      'لائبریری اور داخلوں کی موجودہ صورتحال کیا ہے؟',
    ];
  }

  if (role === 'accountant') {
    return [
      'Which class collected the most and least fees?',
      'Summarize overdue invoices, discounts, and refunds.',
      'Compare actual collections against target and forecast next month.',
    ];
  }
  if (role === 'teacher') {
    return [
      'Which subjects need revision based on recent marks?',
      'Which students need academic support in my assigned classes?',
      'Flag repeated absences or missing attendance submissions.',
    ];
  }
  if (role === 'parent' || role === 'student') {
    return [
      'Summarize published exam averages and recommended revision topics.',
      'What is the attendance rate for the current period?',
    ];
  }
  if (role === 'librarian') {
    return ['Summarize library books, overdue loans, and unpaid fines.'];
  }
  if (role === 'admission_officer') {
    return ['Summarize admissions applications, approvals, and withdrawals.'];
  }
  return [
    'Which class has the highest and lowest fee collection rate?',
    'Identify students needing academic support and explain the evidence.',
    'Flag missing attendance submissions and repeated absences.',
    'Summarize cash flow, pending tasks, admissions, and library overdue loans.',
  ];
}

export function IntelligenceAssistantPanel({
  role,
  providerLabel,
  messages,
  loading,
  onAsk,
}: {
  role: RoleKey;
  providerLabel: string;
  messages: AssistantMessage[];
  loading: boolean;
  onAsk: (question: string, language: 'en' | 'ur') => void;
}) {
  const [question, setQuestion] = useState('');
  const [language, setLanguage] = useState<'en' | 'ur'>('en');

  const suggestions = getSuggestedQuestions(role, language);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) return;
    onAsk(trimmed, language);
    setQuestion('');
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Read-Only School Intelligence Assistant
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Active mode: {providerLabel} — grounded strictly in authorized records.
          </p>
        </div>
        <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setLanguage('en')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              language === 'en'
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => setLanguage('ur')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              language === 'ur'
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            اردو (Urdu)
          </button>
        </div>
      </div>

      <div className="p-5 space-y-4 min-h-[300px] max-h-[520px] overflow-y-auto">
        {messages.length === 0 ? (
          <div className="space-y-4 py-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Ask a question about school operations allowed for your role. Every answer lists the date range, filters, and database records used.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  dir={language === 'ur' ? 'rtl' : 'ltr'}
                  onClick={() => onAsk(s, language)}
                  disabled={loading}
                  className="text-left rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl p-4 ${
                m.role === 'user'
                  ? 'ml-auto max-w-2xl bg-slate-900 text-white dark:bg-blue-600'
                  : 'max-w-3xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-slate-800 dark:text-slate-100'
              }`}
            >
              <p
                dir={m.language === 'ur' ? 'rtl' : 'ltr'}
                className="text-sm leading-relaxed whitespace-pre-line"
              >
                {m.text}
              </p>
              {m.role === 'assistant' && (
                <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>
                      Source engine:{' '}
                      <strong className="font-medium text-slate-700 dark:text-slate-300">
                        {m.providerUsed === 'fallback'
                          ? 'Direct Database Report (Non-AI)'
                          : `${m.providerUsed} (${m.modelName})`}
                      </strong>
                    </span>
                    {typeof m.recordCount === 'number' && (
                      <span className="tabular-nums">Records checked: {m.recordCount}</span>
                    )}
                    {m.dateRange && (m.dateRange.startDate || m.dateRange.endDate) && (
                      <span>
                        Range: {m.dateRange.startDate ?? 'Start'} to {m.dateRange.endDate ?? 'Present'}
                      </span>
                    )}
                  </div>
                  {m.providerNotice && (
                    <p className="text-amber-700 dark:text-amber-400">{m.providerNotice}</p>
                  )}
                  {m.sources && m.sources.length > 0 && (
                    <p>Tables used: {m.sources.join(' · ')}</p>
                  )}
                  {m.notes && m.notes.length > 0 && (
                    <p>Coverage: {m.notes.join(' ')}</p>
                  )}
                  {m.reportLinks && m.reportLinks.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {m.reportLinks.map((lnk) => (
                        <Link
                          key={lnk.path}
                          to={lnk.path}
                          className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {lnk.label}
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
        {loading && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Checking authorized database records...
          </p>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-slate-200 dark:border-slate-800 px-4 py-3 bg-white dark:bg-slate-900"
      >
        <input
          type="text"
          dir={language === 'ur' ? 'rtl' : 'ltr'}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            language === 'ur'
              ? 'اپنے مجاز اسکول ڈیٹا کے بارے میں سوال لکھیں...'
              : 'Ask about fees, grades, attendance, admissions, or library...'
          }
          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-blue-500/30"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="h-4 w-4" />
          Ask
        </button>
      </form>
    </div>
  );
}

export function ReminderDraftsPanel({
  drafts,
  currencyCode,
  busyId,
  onReview,
}: {
  drafts: DraftItem[];
  currencyCode: string;
  busyId: number | null;
  onReview: (id: number, decision: 'approved' | 'rejected') => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Human-in-the-Loop Fee Reminder Drafts
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Drafts remain pending until reviewed by authorized staff. Approval sends an in-app notice to linked guardian accounts and writes an audit entry.
        </p>
      </div>
      {drafts.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No reminder drafts yet. Use the Fee Analytics overdue table to generate a draft for staff review.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {drafts.map((d) => (
            <div key={d.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p
                    dir={d.language === 'ur' ? 'rtl' : 'ltr'}
                    className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                  >
                    {d.subject}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {d.studentName ?? 'Student'} ({d.admissionNo ?? '—'}) · Invoice {d.invoiceNo ?? '—'}
                    {d.balanceCents !== null ? ` · Balance ${formatMoney(d.balanceCents, currencyCode)}` : ''} ·{' '}
                    Language: {d.language.toUpperCase()} · Status: {d.status}
                  </p>
                </div>
                {d.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => onReview(d.id, 'approved')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve &amp; Notify
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => onReview(d.id, 'rejected')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}
              </div>
              <p
                dir={d.language === 'ur' ? 'rtl' : 'ltr'}
                className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-line"
              >
                {d.body}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
