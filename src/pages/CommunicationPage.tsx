import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CalendarPlus, Check, MessageSquarePlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { Modal } from '../components/Modal.tsx';

interface CommPayload {
  announcements: Array<{ id: number; title: string; body: string; targetRole: string; priority: string; publishedAt: string }>;
  conversations: Array<{
    id: number;
    subject: string;
    messages: Array<{ id: number; senderName: string; body: string; sentAt: string }>;
  }>;
  events: Array<{ id: number; title: string; eventType: string; eventDate: string; startTime: string | null; endTime: string | null; location: string | null; description: string | null }>;
  appointments: Array<{ id: number; appointmentDate: string; timeSlot: string; staffName: string; studentName: string; reason: string | null; status: string }>;
  contacts: Array<{ id: number; fullName: string; roleKey: string }>;
}

interface NotificationRow {
  id: number;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export function CommunicationPage() {
  const { apiFetch, hasPermission } = useAuth();
  const [data, setData] = useState<CommPayload | null>(null);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeTarget, setNoticeTarget] = useState<'all' | 'teacher' | 'student' | 'parent' | 'staff'>('all');
  const [noticePriority, setNoticePriority] = useState<'normal' | 'important' | 'urgent'>('normal');
  const [replyText, setReplyText] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newConvOpen, setNewConvOpen] = useState(false);
  const [convForm, setConvForm] = useState({ recipientUserId: 0, subject: '', body: '' });

  const [eventOpen, setEventOpen] = useState(false);
  const [eventForm, setEventForm] = useState({
    title: '',
    eventType: 'school_event' as 'school_event' | 'ptm' | 'exam' | 'holiday',
    eventDate: new Date().toISOString().slice(0, 10),
    startTime: '09:00',
    endTime: '11:00',
    location: '',
    description: '',
  });

  const canPost = hasPermission('communication.manage');
  const canCreateEvents = hasPermission('events.manage');

  const load = useCallback(async () => {
    const [res, notif] = await Promise.all([
      apiFetch<CommPayload>('/api/communication/overview'),
      apiFetch<{ items: NotificationRow[] }>('/api/notifications'),
    ]);
    setData(res);
    setNotifications(notif.items);
    setConvForm((f) => ({ ...f, recipientUserId: f.recipientUserId || (res.contacts[0]?.id ?? 0) }));
  }, [apiFetch]);

  useEffect(() => {
    void load().catch((err) =>
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load communications.' }),
    );
  }, [load]);

  const publishNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/communication/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: noticeTitle,
          body: noticeBody,
          targetRole: noticeTarget,
          priority: noticePriority,
        }),
      });
      setNoticeTitle('');
      setNoticeBody('');
      setMsg({ type: 'ok', text: 'Announcement published to school feed.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to publish announcement.' });
    }
  };

  const startConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/communication/conversations', {
        method: 'POST',
        body: JSON.stringify(convForm),
      });
      setNewConvOpen(false);
      setConvForm((f) => ({ ...f, subject: '', body: '' }));
      setMsg({ type: 'ok', text: 'Conversation started.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to start conversation.' });
    }
  };

  const sendReply = async (convId: number) => {
    const body = (replyText[convId] ?? '').trim();
    if (!body) return;
    try {
      await apiFetch(`/api/communication/conversations/${convId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
      setReplyText((p) => ({ ...p, [convId]: '' }));
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to send reply.' });
    }
  };

  const createEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/events', {
        method: 'POST',
        body: JSON.stringify(eventForm),
      });
      setEventOpen(false);
      setEventForm((f) => ({ ...f, title: '', location: '', description: '' }));
      setMsg({ type: 'ok', text: 'School event added to calendar.' });
      await load();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add event.' });
    }
  };

  const markRead = async (id: number) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    } catch {
      // ignore transient mark-read failure
    }
  };

  if (!data) {
    return <div className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />;
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Notices, Messaging &amp; Calendar</h2>
          <p className="text-sm text-slate-500">Announcements, direct parent-teacher threads, events, and your notification inbox.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreateEvents && (
            <button
              type="button"
              onClick={() => setEventOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Add Event
            </button>
          )}
          <button
            type="button"
            disabled={data.contacts.length === 0}
            onClick={() => setNewConvOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-45 whitespace-nowrap"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New Message
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            msg.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-700 dark:bg-red-950/30 dark:border-red-900 dark:text-red-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Notification Inbox */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold inline-flex items-center gap-2">
            <Bell className="h-4 w-4 text-slate-500" />
            Notifications Inbox
            {unreadCount > 0 && (
              <span className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400">
                ({unreadCount} unread)
              </span>
            )}
          </h3>
        </div>
        {notifications.length === 0 ? (
          <p className="text-xs text-slate-500">No notifications yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
            {notifications.map((n) => (
              <div key={n.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                <div>
                  <p className={n.isRead ? 'font-medium text-slate-600 dark:text-slate-400' : 'font-semibold text-slate-900 dark:text-slate-100'}>
                    {n.title}
                  </p>
                  <p className="text-slate-500 mt-0.5 leading-relaxed">{n.body}</p>
                  <p className="text-[11px] text-slate-400 mt-1 tabular-nums">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => void markRead(n.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 whitespace-nowrap"
                  >
                    <Check className="h-3 w-3" />
                    Mark read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-sm font-semibold">School Notices</h3>
          {canPost && (
            <form onSubmit={publishNotice} className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-4">
              <input required value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)} placeholder="Notice title" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm" />
              <textarea required rows={2} value={noticeBody} onChange={(e) => setNoticeBody(e.target.value)} placeholder="Message body..." className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm" />
              <div className="flex flex-wrap items-center gap-2">
                <select value={noticeTarget} onChange={(e) => setNoticeTarget(e.target.value as typeof noticeTarget)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs">
                  <option value="all">All</option>
                  <option value="parent">Parents</option>
                  <option value="student">Students</option>
                  <option value="teacher">Teachers</option>
                  <option value="staff">Staff</option>
                </select>
                <select value={noticePriority} onChange={(e) => setNoticePriority(e.target.value as typeof noticePriority)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs">
                  <option value="normal">Normal</option>
                  <option value="important">Important</option>
                  <option value="urgent">Urgent</option>
                </select>
                <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white ml-auto">Publish Notice</button>
              </div>
            </form>
          )}
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.announcements.map((a) => (
              <div key={a.id} className="py-3">
                <p className="font-medium text-sm">{a.title}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{a.body}</p>
                <p className="text-xs text-slate-400 mt-1 capitalize">Target: {a.targetRole} · Priority: {a.priority}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-sm font-semibold">Events &amp; PTM Appointments</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.events.map((ev) => (
              <div key={ev.id} className="py-3">
                <div className="flex justify-between gap-2">
                  <p className="font-medium text-sm">{ev.title}</p>
                  <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">{ev.eventDate}</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 capitalize">{ev.eventType.replace('_', ' ')} · {ev.location ?? 'Campus'} · {ev.startTime ?? ''}–{ev.endTime ?? ''}</p>
              </div>
            ))}
          </div>
          {data.appointments.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
              <h4 className="text-xs font-semibold text-slate-500 mb-2">Booked Parent-Teacher Meetings</h4>
              {data.appointments.map((ap) => (
                <div key={ap.id} className="py-2 text-xs">
                  <p className="font-medium">{ap.studentName} with {ap.staffName}</p>
                  <p className="text-slate-500 tabular-nums">{ap.appointmentDate} · {ap.timeSlot} · {ap.reason ?? ''}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <h3 className="text-sm font-semibold">Parent-Teacher Messages ({data.conversations.length})</h3>
        {data.conversations.length === 0 ? (
          <p className="text-sm text-slate-500">No message threads yet. Start a new conversation above.</p>
        ) : (
          <div className="space-y-4">
            {data.conversations.map((c) => (
              <div key={c.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <p className="text-sm font-semibold">{c.subject}</p>
                <div className="space-y-2">
                  {c.messages.map((m) => (
                    <div key={m.id} className="text-xs bg-slate-50 dark:bg-slate-950 rounded-md p-2.5">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{m.senderName}: </span>
                      <span className="text-slate-600 dark:text-slate-300">{m.body}</span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={replyText[c.id] ?? ''}
                    onChange={(e) => setReplyText((p) => ({ ...p, [c.id]: e.target.value }))}
                    placeholder="Write a reply..."
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                  />
                  <button type="button" onClick={() => sendReply(c.id)} className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white">
                    Send
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Start New Conversation Modal */}
      <Modal open={newConvOpen} onClose={() => setNewConvOpen(false)} title="Start New Message Thread">
        <form onSubmit={startConversation} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Recipient</label>
            <select
              value={convForm.recipientUserId}
              onChange={(e) => setConvForm({ ...convForm, recipientUserId: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {data.contacts.map((ct) => (
                <option key={ct.id} value={ct.id}>
                  {ct.fullName} ({ct.roleKey.replace('_', ' ')})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject</label>
            <input required minLength={2} value={convForm.subject} onChange={(e) => setConvForm({ ...convForm, subject: e.target.value })} placeholder="e.g., Math homework progress" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Message</label>
            <textarea required rows={3} value={convForm.body} onChange={(e) => setConvForm({ ...convForm, body: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewConvOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Send Message</button>
          </div>
        </form>
      </Modal>

      {/* Add Event Modal */}
      <Modal open={eventOpen} onClose={() => setEventOpen(false)} title="Add School Calendar Event">
        <form onSubmit={createEvent} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Title</label>
            <input required value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} placeholder="Annual Science Fair" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Type</label>
              <select value={eventForm.eventType} onChange={(e) => setEventForm({ ...eventForm, eventType: e.target.value as typeof eventForm.eventType })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="school_event">School Event</option>
                <option value="ptm">PTM</option>
                <option value="exam">Exam</option>
                <option value="holiday">Holiday</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Date</label>
              <input required type="date" value={eventForm.eventDate} onChange={(e) => setEventForm({ ...eventForm, eventDate: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Start Time</label>
              <input value={eventForm.startTime} onChange={(e) => setEventForm({ ...eventForm, startTime: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">End Time</label>
              <input value={eventForm.endTime} onChange={(e) => setEventForm({ ...eventForm, endTime: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Location</label>
            <input value={eventForm.location} onChange={(e) => setEventForm({ ...eventForm, location: e.target.value })} placeholder="Main Auditorium" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEventOpen(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white">Save Event</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
