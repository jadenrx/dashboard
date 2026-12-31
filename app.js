/* ==========================================================================
   Dashboard 2027 — Application Logic
   Pure vanilla JS, zero dependencies, localStorage persistence
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'dashboard2027_state_v1';
  const VIEW_ORDER = ['overview', 'routine', 'tasks', 'health', 'goals', 'reminders'];

  // ------------------------------------------------------------------------
  // Date & Format Helpers (Always Local Time)
  // ------------------------------------------------------------------------
  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toLocalDateStr(d = new Date()) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function toLocalDateTimeStr(d = new Date()) {
    return `${toLocalDateStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function addDays(dateStr, days) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d + days);
    return toLocalDateStr(dt);
  }

  function parseLocalDate(dateStr) {
    if (!dateStr) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function parseLocalDateTime(dtStr) {
    if (!dtStr) return null;
    const [datePart, timePart = '09:00'] = dtStr.split('T');
    const [y, m, d] = datePart.split('-').map(Number);
    const [hh, mm] = timePart.split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  }

  function formatShortDate(dateStr) {
    if (!dateStr) return '';
    const today = toLocalDateStr();
    const tomorrow = addDays(today, 1);
    const yesterday = addDays(today, -1);
    if (dateStr === today) return 'Today';
    if (dateStr === tomorrow) return 'Tomorrow';
    if (dateStr === yesterday) return 'Yesterday';
    const dt = parseLocalDate(dateStr);
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function formatRelativeDateTime(dtStr) {
    const dt = parseLocalDateTime(dtStr);
    if (!dt) return '';
    const now = new Date();
    const diffMs = dt - now;
    const absMin = Math.round(Math.abs(diffMs) / 60000);
    const timeLabel = dt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    const dayLabel = formatShortDate(dtStr.split('T')[0]);

    if (diffMs < 0) {
      if (absMin < 60) return `Overdue · ${absMin}m ago`;
      if (absMin < 1440) return `Overdue · ${Math.round(absMin / 60)}h ago`;
      return `Overdue · ${dayLabel} ${timeLabel}`;
    }
    if (absMin === 0) return 'Due now';
    if (absMin < 60) return `In ${absMin} min · ${timeLabel}`;
    if (absMin < 360) {
      const hrs = Math.floor(absMin / 60);
      const mins = absMin % 60;
      return `In ${hrs}h${mins ? ` ${mins}m` : ''} · ${timeLabel}`;
    }
    return `${dayLabel} · ${timeLabel}`;
  }

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function minutesFromHHMM(hhmm) {
    const [h, m] = (hhmm || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function formatDuration(mins) {
    const n = Number(mins) || 0;
    if (n >= 60) {
      const h = Math.floor(n / 60);
      const m = n % 60;
      return m ? `${h}h ${m}m` : `${h}h`;
    }
    return `${n}m`;
  }

  function isSafeUrl(url) {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }

  function formatRelativePast(isoStr) {
    if (!isoStr) return '';
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return '';
    const diffSec = Math.max(0, Math.round((Date.now() - dt.getTime()) / 1000));
    if (diffSec < 60) return 'just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function getTodayGoogleEvents() {
    const today = toLocalDateStr();
    const events = Array.isArray(state.google?.events) ? state.google.events : [];
    return events.filter(ev => {
      const start = new Date(ev.start);
      const end = new Date(ev.end || ev.start);
      if (Number.isNaN(start.getTime())) return false;
      const startStr = toLocalDateStr(start);
      if (ev.allDay) {
        const endDate = new Date(end.getTime() - 1);
        const endStr = toLocalDateStr(endDate);
        return startStr <= today && endStr >= today;
      }
      return startStr === today;
    }).sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return (a.start || '').localeCompare(b.start || '');
    });
  }

  function getUpcomingGoogleEvents(limit = 10) {
    const today = toLocalDateStr();
    const events = Array.isArray(state.google?.events) ? state.google.events : [];
    return events.filter(ev => {
      const start = new Date(ev.start);
      return !Number.isNaN(start.getTime()) && toLocalDateStr(start) > today;
    }).sort((a, b) => (a.start || '').localeCompare(b.start || '')).slice(0, limit);
  }

  // ------------------------------------------------------------------------
  // Starter Data (Realistic, Clean, Immediately Editable)
  // ------------------------------------------------------------------------
  function createDefaultState() {
    const today = toLocalDateStr();
    const now = new Date();
    const inTwoHours = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    const tonight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 19, 30);
    const tomorrowMorning = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0);
    const nextWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 4, 15, 0);

    // Seed 6 days of prior health history so sparkbar looks alive right away
    const healthHistory = {};
    const sampleScores = [71, 86, 57, 100, 86, 71];
    for (let i = 6; i >= 1; i--) {
      healthHistory[addDays(today, -i)] = sampleScores[6 - i];
    }

    return {
      version: 1,
      theme: 'light',
      lastActiveDate: today,
      intention: 'Finish key year-end wrap-up and plan Q1 2027 priorities.',
      water: 4,
      waterGoal: 8,
      mood: 4,
      healthStreak: 5,
      healthHistory,
      notificationsEnabled: false,
      notifiedIds: [],
      google: {
        scriptUrl: '',
        token: '',
        lastSyncedAt: '2026-12-30T09:02:00.000Z',
        autoSyncMinutes: 15,
        twoWayTasks: true,
        calendarDays: 31,
        calendarFilter: '',
        events: [
          {
            id: '20261231_nk36de7moqsr25n912fdfbo7pk',
            title: "New Year's Eve",
            start: '2026-12-30T16:00:00.000Z',
            end: '2026-12-31T16:00:00.000Z',
            allDay: true,
            location: '',
            notes: 'Observance',
            calendarName: 'Holidays in Malaysia',
            color: '#16a765'
          },
          {
            id: '20270101_ii9fome8j3meqk6sstuifs30i0',
            title: "New Year's Day (regional holiday)",
            start: '2026-12-31T16:00:00.000Z',
            end: '2027-01-01T16:00:00.000Z',
            allDay: true,
            location: '',
            notes: 'Public holiday in Malacca, Negeri Sembilan, Pahang, Penang, Perak, Selangor, Sabah, Sarawak, Kuala Lumpur, Labuan, Putrajaya',
            calendarName: 'Holidays in Malaysia',
            color: '#16a765'
          },
          {
            id: '20270106_7acgnb4irjcm7lh829b5k4k7es',
            title: "Isra and Mi'raj (regional holiday) (tentative)",
            start: '2027-01-05T16:00:00.000Z',
            end: '2027-01-06T16:00:00.000Z',
            allDay: true,
            location: '',
            notes: 'Public holiday in Kedah, Negeri Sembilan, Perlis, Terengganu. Date is tentative and may change.',
            calendarName: 'Holidays in Malaysia',
            color: '#16a765'
          },
          {
            id: '20270122_upvt87kmu2tt1etq93em95qkh8',
            title: 'Thaipusam (regional holiday)',
            start: '2027-01-21T16:00:00.000Z',
            end: '2027-01-22T16:00:00.000Z',
            allDay: true,
            location: '',
            notes: 'Public holiday in Johor, Negeri Sembilan, Penang, Perak, Selangor, Kuala Lumpur, Putrajaya',
            calendarName: 'Holidays in Malaysia',
            color: '#16a765'
          }
        ],
        taskLists: [],
        lastError: '',
        tasksWarning: ''
      },
      routine: [
        {
          id: uid('rt'),
          time: '08:30',
          duration: 30,
          title: 'Morning triage & daily planning',
          category: 'Admin',
          notes: 'Review calendar, inbox, and pick top 3 priorities.',
          done: true
        },
        {
          id: uid('rt'),
          time: '09:00',
          duration: 90,
          title: 'Deep work block — core project',
          category: 'Deep Work',
          notes: 'Phone on Do Not Disturb. Zero chat notifications.',
          done: true
        },
        {
          id: uid('rt'),
          time: '10:30',
          duration: 15,
          title: 'Stretch & hydration break',
          category: 'Break',
          notes: 'Step away from screens, refill water.',
          done: true
        },
        {
          id: uid('rt'),
          time: '10:45',
          duration: 75,
          title: 'Meetings, collaboration & code/doc reviews',
          category: 'Meeting',
          notes: 'Clear blockers for teammates.',
          done: false
        },
        {
          id: uid('rt'),
          time: '12:00',
          duration: 60,
          title: 'Lunch & short outdoor walk',
          category: 'Break',
          notes: '15 min sunlight walk after eating.',
          done: false
        },
        {
          id: uid('rt'),
          time: '13:30',
          duration: 90,
          title: 'Afternoon focus sprint',
          category: 'Deep Work',
          notes: 'Deliver the main milestone for the day.',
          done: false
        },
        {
          id: uid('rt'),
          time: '15:30',
          duration: 60,
          title: 'Email, messages & follow-ups',
          category: 'Admin',
          notes: 'Batch replies and update task tracker.',
          done: false
        },
        {
          id: uid('rt'),
          time: '17:00',
          duration: 30,
          title: 'End-of-day shutdown review',
          category: 'Review',
          notes: 'Log wins, clear desk, set tomorrow’s #1 task.',
          done: false
        }
      ],
      tasks: [
        {
          id: uid('tk'),
          title: 'Draft 2027 annual review & top 3 themes',
          priority: 'high',
          status: 'in_progress',
          dueDate: today,
          category: 'Personal',
          notes: 'Capture what energized me in 2026 and what to drop.',
          subtasks: [
            { id: uid('st'), text: 'Review 2026 wins & lessons', done: true },
            { id: uid('st'), text: 'Define Q1 focus areas', done: false }
          ],
          done: false
        },
        {
          id: uid('tk'),
          title: 'Send final project status update to team',
          priority: 'high',
          status: 'todo',
          dueDate: today,
          category: 'Work',
          notes: 'Include January kickoff milestones and owners.',
          subtasks: [],
          done: false
        },
        {
          id: uid('tk'),
          title: 'Reconcile December budget & subscriptions',
          priority: 'medium',
          status: 'todo',
          dueDate: today,
          category: 'Finance',
          notes: 'Cancel unused SaaS tools before renewal.',
          subtasks: [],
          done: false
        },
        {
          id: uid('tk'),
          title: 'Schedule annual dental & health checkup',
          priority: 'medium',
          status: 'todo',
          dueDate: addDays(today, 2),
          category: 'Health',
          notes: '',
          subtasks: [],
          done: false
        },
        {
          id: uid('tk'),
          title: 'Back up photos & archive 2026 folders',
          priority: 'low',
          status: 'todo',
          dueDate: addDays(today, 3),
          category: 'Personal',
          notes: '',
          subtasks: [],
          done: false
        },
        {
          id: uid('tk'),
          title: 'Clean desk setup & organize cables',
          priority: 'low',
          status: 'done',
          dueDate: today,
          category: 'Personal',
          notes: '',
          subtasks: [],
          done: true
        }
      ],
      health: [
        { id: uid('hl'), title: 'Morning hydration (500ml water)', target: 'Upon waking', category: 'Nutrition', done: true },
        { id: uid('hl'), title: 'Nutritious high-protein breakfast', target: '30g+ protein', category: 'Nutrition', done: true },
        { id: uid('hl'), title: 'Exercise / strength or cardio', target: '40 min', category: 'Movement', done: false },
        { id: uid('hl'), title: 'Daily step goal', target: '8,000+ steps', category: 'Movement', done: false },
        { id: uid('hl'), title: 'Mobility & posture stretch', target: '10 min', category: 'Recovery', done: true },
        { id: uid('hl'), title: 'Vitamins / supplements', target: 'With meal', category: 'Wellness', done: true },
        { id: uid('hl'), title: 'Screen-free wind-down before bed', target: '30 min', category: 'Sleep', done: false }
      ],
      goals: [
        {
          id: uid('gl'),
          title: 'Build consistent fitness & run a half marathon',
          category: 'Health',
          color: 'sage',
          targetDate: '2027-06-30',
          quarter: 'Q2 2027',
          description: 'Train 4x per week, protect recovery, and build sustainable endurance.',
          progress: 25,
          milestones: [
            { id: uid('ms'), text: 'Complete 4-week base running habit', done: true },
            { id: uid('ms'), text: 'Run a comfortable 10K', done: false },
            { id: uid('ms'), text: 'Register for spring half marathon', done: false },
            { id: uid('ms'), text: 'Finish race day under target pace', done: false }
          ]
        },
        {
          id: uid('gl'),
          title: 'Grow emergency & investment fund',
          category: 'Finance',
          color: 'amber',
          targetDate: '2027-12-31',
          quarter: '2027',
          description: 'Automate monthly transfers and review portfolio allocation quarterly.',
          progress: 50,
          milestones: [
            { id: uid('ms'), text: 'Automate monthly savings transfer', done: true },
            { id: uid('ms'), text: 'Audit recurring subscriptions', done: true },
            { id: uid('ms'), text: 'Hit mid-year savings milestone', done: false },
            { id: uid('ms'), text: 'Complete year-end rebalance', done: false }
          ]
        },
        {
          id: uid('gl'),
          title: 'Ship 2 meaningful side projects',
          category: 'Career',
          color: 'slate',
          targetDate: '2027-09-30',
          quarter: 'Q3 2027',
          description: 'Focus on finishing and sharing polished tools instead of starting too many.',
          progress: 25,
          milestones: [
            { id: uid('ms'), text: 'Pick & scope project #1', done: true },
            { id: uid('ms'), text: 'Launch MVP to first 10 users', done: false },
            { id: uid('ms'), text: 'Collect feedback & iterate', done: false },
            { id: uid('ms'), text: 'Ship project #2', done: false }
          ]
        },
        {
          id: uid('gl'),
          title: 'Read 24 books across fiction & non-fiction',
          category: 'Learning',
          color: 'plum',
          targetDate: '2027-12-31',
          quarter: '2027',
          description: 'Read 20 pages each night before sleep and log favorite takeaways.',
          progress: 15,
          milestones: [
            { id: uid('ms'), text: 'Create 2027 reading list (12 starter books)', done: true },
            { id: uid('ms'), text: 'Finish 6 books (Q1)', done: false },
            { id: uid('ms'), text: 'Finish 12 books (Mid-year)', done: false },
            { id: uid('ms'), text: 'Finish 24 books', done: false }
          ]
        }
      ],
      reminders: [
        {
          id: uid('rm'),
          title: 'Hydrate, stand up & eye rest',
          dueAt: toLocalDateTimeStr(inTwoHours),
          repeat: 'daily',
          pinned: true,
          notes: '20-20-20 rule for eyes.',
          done: false
        },
        {
          id: uid('rm'),
          title: 'Evening reflection & clothes ready for tomorrow',
          dueAt: toLocalDateTimeStr(tonight),
          repeat: 'daily',
          pinned: false,
          notes: 'Write down tomorrow’s top priority.',
          done: false
        },
        {
          id: uid('rm'),
          title: 'Weekly review & calendar audit',
          dueAt: toLocalDateTimeStr(tomorrowMorning),
          repeat: 'weekly',
          pinned: true,
          notes: 'Check upcoming deadlines and reminders.',
          done: false
        },
        {
          id: uid('rm'),
          title: 'Confirm New Year family dinner plans',
          dueAt: toLocalDateTimeStr(nextWeek),
          repeat: 'none',
          pinned: false,
          notes: '',
          done: false
        }
      ]
    };
  }

  // ------------------------------------------------------------------------
  // State Loading, Saving & Daily Rollover
  // ------------------------------------------------------------------------
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return createDefaultState();
      // Ensure required keys exist
      const defaults = createDefaultState();
      return {
        ...defaults,
        ...parsed,
        routine: Array.isArray(parsed.routine) ? parsed.routine : defaults.routine,
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : defaults.tasks,
        health: Array.isArray(parsed.health) ? parsed.health : defaults.health,
        goals: Array.isArray(parsed.goals) ? parsed.goals : defaults.goals,
        reminders: Array.isArray(parsed.reminders) ? parsed.reminders : defaults.reminders,
        healthHistory: parsed.healthHistory && typeof parsed.healthHistory === 'object' ? parsed.healthHistory : {},
        notifiedIds: Array.isArray(parsed.notifiedIds) ? parsed.notifiedIds : [],
        google: {
          ...defaults.google,
          ...(parsed.google && typeof parsed.google === 'object' ? parsed.google : {}),
          events: (Array.isArray(parsed.google?.events) && parsed.google.events.length) || parsed.google?.scriptUrl
            ? (parsed.google?.events || [])
            : defaults.google.events,
          taskLists: Array.isArray(parsed.google?.taskLists) ? parsed.google.taskLists : []
        }
      };
    } catch {
      return createDefaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      showToast('Could not save — browser storage may be full.');
    }
  }

  function performDailyRollover() {
    const today = toLocalDateStr();
    if (state.lastActiveDate === today) return;

    const prevDate = state.lastActiveDate;
    const prevTotal = state.health.length || 1;
    const prevDone = state.health.filter(h => h.done).length;
    const prevPct = Math.round((prevDone / prevTotal) * 100);

    if (prevDate) {
      state.healthHistory[prevDate] = prevPct;
      // Keep only last 30 days
      const keys = Object.keys(state.healthHistory).sort();
      if (keys.length > 30) {
        keys.slice(0, keys.length - 30).forEach(k => delete state.healthHistory[k]);
      }
      const gapDays = Math.round((parseLocalDate(today) - parseLocalDate(prevDate)) / 86400000);
      if (gapDays === 1 && prevPct >= 60) {
        state.healthStreak = (state.healthStreak || 0) + 1;
      } else if (gapDays > 1 || prevPct < 60) {
        state.healthStreak = 0;
      }
    }

    state.routine.forEach(item => { item.done = false; });
    state.health.forEach(item => { item.done = false; });
    state.water = 0;
    state.mood = null;
    state.intention = '';
    state.lastActiveDate = today;
    state.notifiedIds = [];
    saveState();
  }

  // ------------------------------------------------------------------------
  // App Runtime State (UI-only)
  // ------------------------------------------------------------------------
  let state = loadState();
  performDailyRollover();

  const ui = {
    view: 'overview',
    taskFilter: 'today',       // today | upcoming | all | done
    taskPriority: 'all',       // all | high | medium | low
    taskLayout: 'list',        // list | board
    goalFilter: 'all',         // all | Health | Finance | Career | Learning | Personal
    reminderFilter: 'active',  // active | overdue | done
    routineFilter: 'all',
    googleSyncing: false,
    cmdIndex: 0,
    cmdActions: []
  };

  let googleAutoSyncTimer = null;

  // Focus Timer (in-memory)
  const timer = {
    duration: 25 * 60,
    secondsLeft: 25 * 60,
    running: false,
    intervalId: null,
    label: 'Deep Work'
  };

  let undoBuffer = null;

  // ------------------------------------------------------------------------
  // Metrics & Computed Helpers
  // ------------------------------------------------------------------------
  function getRoutineStats() {
    const total = state.routine.length;
    const done = state.routine.filter(r => r.done).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    const totalMin = state.routine.reduce((s, r) => s + (Number(r.duration) || 0), 0);
    return { total, done, pct, totalMin };
  }

  function getTaskStats() {
    const today = toLocalDateStr();
    const active = state.tasks.filter(t => !t.done);
    const done = state.tasks.filter(t => t.done);
    const todayList = state.tasks.filter(t => !t.done && (!t.dueDate || t.dueDate <= today));
    const todayDone = state.tasks.filter(t => t.done && t.dueDate === today);
    const denom = todayList.length + todayDone.length;
    const pct = denom ? Math.round((todayDone.length / denom) * 100) : (state.tasks.length ? Math.round((done.length / state.tasks.length) * 100) : 0);
    const overdue = active.filter(t => t.dueDate && t.dueDate < today).length;
    return { activeCount: active.length, doneCount: done.length, dueToday: todayList.length, todayDone: todayDone.length, overdue, pct };
  }

  function getHealthStats() {
    const total = state.health.length;
    const done = state.health.filter(h => h.done).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    return { total, done, pct };
  }

  function getGoalStats() {
    const total = state.goals.length;
    const avg = total ? Math.round(state.goals.reduce((s, g) => s + (Number(g.progress) || 0), 0) / total) : 0;
    const completed = state.goals.filter(g => (Number(g.progress) || 0) >= 100).length;
    return { total, avg, completed };
  }

  function getReminderStats() {
    const now = new Date();
    const active = state.reminders.filter(r => !r.done);
    const overdue = active.filter(r => {
      const dt = parseLocalDateTime(r.dueAt);
      return dt && dt < now;
    });
    const next = [...active].sort((a, b) => (a.dueAt || '').localeCompare(b.dueAt || ''))[0] || null;
    return { activeCount: active.length, overdueCount: overdue.length, next };
  }

  function getCurrentRoutineId() {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const sorted = [...state.routine].sort((a, b) => minutesFromHHMM(a.time) - minutesFromHHMM(b.time));
    for (const r of sorted) {
      const start = minutesFromHHMM(r.time);
      const end = start + (Number(r.duration) || 30);
      if (nowMin >= start && nowMin < end) return r.id;
    }
    return null;
  }

  function sortRoutine(list) {
    return [...list].sort((a, b) => minutesFromHHMM(a.time) - minutesFromHHMM(b.time));
  }

  function advanceRecurringDateTime(dtStr, repeat) {
    const dt = parseLocalDateTime(dtStr) || new Date();
    const now = new Date();
    let next = new Date(dt.getTime());
    const step = () => {
      if (repeat === 'daily') next.setDate(next.getDate() + 1);
      else if (repeat === 'weekdays') {
        do { next.setDate(next.getDate() + 1); } while (next.getDay() === 0 || next.getDay() === 6);
      } else if (repeat === 'weekly') next.setDate(next.getDate() + 7);
      else if (repeat === 'monthly') next.setMonth(next.getMonth() + 1);
    };
    step();
    // Ensure it lands in the future if overdue
    let guard = 0;
    while (next <= now && guard < 365) {
      step();
      guard++;
    }
    return toLocalDateTimeStr(next);
  }

  // ------------------------------------------------------------------------
  // SVG Helpers
  // ------------------------------------------------------------------------
  const ICONS = {
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    edit: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
    clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
    play: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
    checkSquare: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><polyline points="9 12 11 14 15 10"/></svg>',
    heart: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    target: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg>',
    bell: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    drop: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
    pin: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M16 3H8v2h1v5l-2 2v2h4v7h2v-7h4v-2l-2-2V5h1z"/></svg>',
    snooze: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6M22 6l-3-3"/></svg>',
    repeat: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
    arrowRight: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    arrowLeft: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>'
  };

  function renderRing(pct, colorClass = '') {
    const r = 20;
    const c = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(100, pct));
    const offset = c - (clamped / 100) * c;
    return `
      <div class="ring-wrap" aria-hidden="true">
        <svg width="48" height="48" viewBox="0 0 48 48">
          <circle class="ring-bg" cx="24" cy="24" r="${r}"></circle>
          <circle class="ring-fg ${colorClass}" cx="24" cy="24" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
        </svg>
        <span class="ring-label">${clamped}%</span>
      </div>
    `;
  }

  function categoryTagClass(cat) {
    switch ((cat || '').toLowerCase()) {
      case 'deep work':
      case 'work':
      case 'career':
      case 'movement':
        return 'tag-slate';
      case 'high':
      case 'urgent':
      case 'sleep':
        return 'tag-danger';
      case 'medium':
      case 'admin':
      case 'finance':
        return 'tag-amber';
      case 'break':
      case 'health':
      case 'nutrition':
      case 'recovery':
      case 'wellness':
        return 'tag-sage';
      case 'review':
      case 'learning':
        return 'tag-plum';
      default:
        return 'tag-neutral';
    }
  }

  // ------------------------------------------------------------------------
  // Theme, Header Clock & Badges
  // ------------------------------------------------------------------------
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');
  }

  function updateClockAndGreeting() {
    const now = new Date();
    const hour = now.getHours();
    let greeting = 'Good evening';
    if (hour < 5) greeting = 'Up late';
    else if (hour < 12) greeting = 'Good morning';
    else if (hour < 18) greeting = 'Good afternoon';

    const greetEl = document.getElementById('greeting-text');
    const dateEl = document.getElementById('live-date');
    const clockEl = document.getElementById('live-clock');
    const countdownEl = document.getElementById('year-countdown');

    if (greetEl) greetEl.textContent = greeting;
    if (dateEl) {
      dateEl.textContent = now.toLocaleDateString(undefined, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      });
    }
    if (clockEl) {
      clockEl.textContent = now.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
    }
    if (countdownEl) {
      const target2027 = new Date(2027, 0, 1);
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (now < target2027) {
        const days = Math.round((target2027 - startToday) / 86400000);
        countdownEl.textContent = `${days} day${days === 1 ? '' : 's'} to 2027`;
      } else {
        const startYear = new Date(now.getFullYear(), 0, 1);
        const endYear = new Date(now.getFullYear() + 1, 0, 1);
        const dayOfYear = Math.floor((startToday - startYear) / 86400000) + 1;
        const pct = Math.round(((now - startYear) / (endYear - startYear)) * 100);
        countdownEl.textContent = `Day ${dayOfYear} · ${pct}% of ${now.getFullYear()}`;
      }
    }

    // Check daily rollover automatically if tab stays open past midnight
    if (state.lastActiveDate !== toLocalDateStr(now)) {
      performDailyRollover();
      render();
    }

    // Check due reminder alerts
    checkDueReminderNotifications(now);
  }

  function updateNavBadges() {
    const rt = getRoutineStats();
    const tk = getTaskStats();
    const hl = getHealthStats();
    const gl = getGoalStats();
    const rm = getReminderStats();

    document.getElementById('badge-routine').textContent = `${rt.done}/${rt.total}`;
    document.getElementById('badge-tasks').textContent = `${tk.activeCount}`;
    document.getElementById('badge-health').textContent = `${hl.done}/${hl.total}`;
    document.getElementById('badge-goals').textContent = `${gl.avg}%`;
    document.getElementById('badge-reminders').textContent = `${rm.activeCount}`;

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === ui.view);
    });

    const notifyLabel = document.getElementById('menu-notify-label');
    if (notifyLabel) {
      if (!('Notification' in window)) {
        notifyLabel.textContent = 'Alerts unsupported here';
      } else if (state.notificationsEnabled && Notification.permission === 'granted') {
        notifyLabel.textContent = 'Disable reminder alerts';
      } else {
        notifyLabel.textContent = 'Enable reminder alerts';
      }
    }

    const intentionInput = document.getElementById('daily-intention');
    if (intentionInput && document.activeElement !== intentionInput) {
      intentionInput.value = state.intention || '';
    }

    updateGoogleSyncPill();
  }

  function updateGoogleSyncPill() {
    const btn = document.getElementById('btn-google-sync');
    const lbl = document.getElementById('google-sync-label');
    if (!btn || !lbl) return;
    btn.classList.remove('connected', 'syncing', 'error');
    const g = state.google || {};
    if (ui.googleSyncing) {
      btn.classList.add('syncing');
      lbl.textContent = 'Syncing...';
    } else if (g.lastError) {
      btn.classList.add('error');
      lbl.textContent = 'Sync error';
    } else if (g.scriptUrl && g.lastSyncedAt) {
      btn.classList.add('connected');
      lbl.textContent = `Synced ${formatRelativePast(g.lastSyncedAt)}`;
    } else if (g.events && g.events.length) {
      btn.classList.add('connected');
      lbl.textContent = `${g.events.length} events`;
    } else {
      lbl.textContent = 'Google Sync';
    }
  }

  // ------------------------------------------------------------------------
  // Notification Support (Optional Browser Alerts)
  // ------------------------------------------------------------------------
  function checkDueReminderNotifications(now) {
    if (!state.notificationsEnabled) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    let changed = false;
    state.reminders.forEach(r => {
      if (r.done || state.notifiedIds.includes(r.id)) return;
      const dt = parseLocalDateTime(r.dueAt);
      if (dt && dt <= now && now - dt < 3600 * 1000) {
        try {
          new Notification('Dashboard 2027 Reminder', { body: r.title });
          state.notifiedIds.push(r.id);
          changed = true;
        } catch {
          // ignore notification errors
        }
      }
    });
    if (changed) saveState();
  }

  // ------------------------------------------------------------------------
  // Render Building Blocks
  // ------------------------------------------------------------------------
  function renderMetricsStrip() {
    const rt = getRoutineStats();
    const tk = getTaskStats();
    const hl = getHealthStats();
    const gl = getGoalStats();
    const rm = getReminderStats();
    const gcalToday = getTodayGoogleEvents().length;

    return `
      <section class="metrics-strip" aria-label="Daily progress summary">
        <button class="metric-card" data-nav="routine" type="button">
          <div class="metric-meta">
            <span class="metric-label">Work Routine</span>
            <span class="metric-value">${rt.done}<span class="muted" style="font-size:15px;font-weight:500;"> / ${rt.total}</span></span>
            <span class="metric-sub">${formatDuration(rt.totalMin)}${gcalToday ? ` · ${gcalToday} GCal` : ' scheduled'}</span>
          </div>
          ${renderRing(rt.pct, '')}
        </button>

        <button class="metric-card" data-nav="tasks" type="button">
          <div class="metric-meta">
            <span class="metric-label">Tasks</span>
            <span class="metric-value">${tk.activeCount}<span class="muted" style="font-size:15px;font-weight:500;"> open</span></span>
            <span class="metric-sub">${tk.overdue ? `${tk.overdue} overdue · ` : ''}${tk.dueToday} due today</span>
          </div>
          ${renderRing(tk.pct, 'slate')}
        </button>

        <button class="metric-card" data-nav="health" type="button">
          <div class="metric-meta">
            <span class="metric-label">Health Checklist</span>
            <span class="metric-value">${hl.done}<span class="muted" style="font-size:15px;font-weight:500;"> / ${hl.total}</span></span>
            <span class="metric-sub">${state.water}/${state.waterGoal} water · ${state.healthStreak || 0}d streak</span>
          </div>
          ${renderRing(hl.pct, 'amber')}
        </button>

        <button class="metric-card" data-nav="goals" type="button">
          <div class="metric-meta">
            <span class="metric-label">2027 Goals</span>
            <span class="metric-value">${gl.avg}<span class="muted" style="font-size:15px;font-weight:500;">%</span></span>
            <span class="metric-sub">${gl.total} active · ${rm.overdueCount ? `${rm.overdueCount} alert overdue` : `${rm.activeCount} reminders`}</span>
          </div>
          ${renderRing(gl.avg, 'plum')}
        </button>
      </section>
    `;
  }

  function renderRoutineCard(compact = true) {
    const rt = getRoutineStats();
    const currentId = getCurrentRoutineId();
    const sorted = sortRoutine(state.routine);
    const todayEvents = getTodayGoogleEvents();
    const now = new Date();

    const filterHtml = compact ? '' : `
      <div class="pill-row">
        ${['all', 'Calendar', 'Deep Work', 'Meeting', 'Admin', 'Break', 'Review'].map(cat => `
          <button class="filter-pill ${ui.routineFilter === cat ? 'active' : ''}" data-action="filter-routine" data-value="${escapeHtml(cat)}" type="button">
            ${cat === 'all' ? 'All blocks' : cat === 'Calendar' ? `Google Calendar (${todayEvents.length})` : escapeHtml(cat)}
          </button>
        `).join('')}
      </div>
    `;

    // Build merged chronological timeline entries (routine blocks + Google Calendar events)
    const entries = [];
    const showRoutine = compact || ui.routineFilter !== 'Calendar';
    const showCal = compact || ui.routineFilter === 'all' || ui.routineFilter === 'Calendar';

    if (showRoutine) {
      const rItems = compact ? sorted : sorted.filter(r => ui.routineFilter === 'all' || r.category === ui.routineFilter);
      rItems.forEach(r => {
        entries.push({ kind: 'routine', sortKey: minutesFromHHMM(r.time), data: r });
      });
    }

    if (showCal) {
      todayEvents.forEach(ev => {
        const start = new Date(ev.start);
        const sortKey = ev.allDay ? -1 : start.getHours() * 60 + start.getMinutes();
        entries.push({ kind: 'gcal', sortKey, data: ev });
      });
    }

    entries.sort((a, b) => a.sortKey - b.sortKey);

    const rowsHtml = entries.length ? entries.map(entry => {
      if (entry.kind === 'gcal') {
        const ev = entry.data;
        const start = new Date(ev.start);
        const end = new Date(ev.end || ev.start);
        const timeStr = ev.allDay ? 'All day' : `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;
        const endStr = ev.allDay ? '' : `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
        const durMin = ev.allDay ? 0 : Math.max(0, Math.round((end - start) / 60000));
        const isCurrent = !ev.allDay && now >= start && now < end;
        const isPast = !ev.allDay && now >= end;
        const dotStyle = ev.color ? ` style="background:${escapeHtml(ev.color)};"` : '';
        return `
          <div class="gcal-event-item ${isCurrent ? 'current' : ''} ${isPast ? 'past' : ''}">
            <div class="gcal-time">${escapeHtml(timeStr)}${endStr ? `<div class="muted" style="font-weight:400;font-size:10.5px;">${escapeHtml(endStr)}</div>` : ''}</div>
            <span class="gcal-bar-dot"${dotStyle} aria-hidden="true"></span>
            <div class="routine-body">
              <div class="routine-title">
                <span>${escapeHtml(ev.title)}</span>
                ${isCurrent ? '<span class="now-pill">Now</span>' : ''}
                <span class="google-badge">${escapeHtml(ev.calendarName || 'Calendar')}</span>
              </div>
              <div class="gcal-meta-row">
                ${durMin ? `<span>${formatDuration(durMin)}</span>` : '<span>All-day event</span>'}
                ${ev.location ? `<span>· ${escapeHtml(ev.location)}</span>` : ''}
              </div>
            </div>
            <div class="item-actions" style="opacity:1;">
              ${!ev.allDay ? `<button class="icon-btn icon-btn-xs" data-action="start-focus-item" data-title="${escapeHtml(ev.title)}" data-minutes="${Math.min(60, Math.max(5, durMin || 25))}" title="Start focus timer" type="button">${ICONS.play}</button>` : ''}
            </div>
          </div>
        `;
      }

      const r = entry.data;
      const isCurrent = !r.done && r.id === currentId;
      return `
        <div class="routine-item ${r.done ? 'done' : ''} ${isCurrent ? 'current' : ''}">
          <div class="routine-time">${escapeHtml(r.time)}</div>
          <button class="check-btn round ${r.done ? 'checked' : ''}" data-action="toggle-routine" data-id="${escapeHtml(r.id)}" type="button" aria-label="Toggle ${escapeHtml(r.title)}">
            ${ICONS.check}
          </button>
          <div class="routine-body">
            <div class="routine-title">
              <span class="routine-title-text">${escapeHtml(r.title)}</span>
              ${isCurrent ? '<span class="now-pill">Now</span>' : ''}
              <span class="tag ${categoryTagClass(r.category)}">${escapeHtml(r.category || 'Routine')}</span>
            </div>
            <div class="routine-meta">
              <span>${formatDuration(r.duration)}</span>
              ${r.notes ? `<span>· ${escapeHtml(r.notes)}</span>` : ''}
            </div>
          </div>
          <div class="item-actions">
            <button class="icon-btn icon-btn-xs" data-action="start-focus-item" data-title="${escapeHtml(r.title)}" data-minutes="${Math.min(60, Math.max(5, Number(r.duration) || 25))}" title="Start focus timer" type="button">${ICONS.play}</button>
            <button class="icon-btn icon-btn-xs" data-action="edit-routine" data-id="${escapeHtml(r.id)}" title="Edit" type="button">${ICONS.edit}</button>
            <button class="icon-btn icon-btn-xs" data-action="delete-routine" data-id="${escapeHtml(r.id)}" title="Delete" type="button">${ICONS.trash}</button>
          </div>
        </div>
      `;
    }).join('') : `<div class="empty-state"><strong>No routine blocks or events</strong>Add a block or connect Google Calendar to see today’s schedule.</div>`;

    const calSub = todayEvents.length ? ` · ${todayEvents.length} calendar event${todayEvents.length === 1 ? '' : 's'}` : '';

    return `
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon sage">${ICONS.clock}</span>
            <div>
              <h2 class="card-title">Daily Work Routine</h2>
              <p class="card-subtitle">${rt.done} of ${rt.total} blocks completed · ${rt.pct}%${calSub}</p>
            </div>
          </div>
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm" data-action="open-add-routine" type="button">${ICONS.plus} Block</button>
            ${compact ? `<button class="link-btn" data-nav="routine" type="button">Timer & full view</button>` : ''}
          </div>
        </div>
        ${filterHtml}
        <div class="routine-list">${rowsHtml}</div>
      </section>
    `;
  }

  function getFilteredTasks() {
    const today = toLocalDateStr();
    let list = [...state.tasks];

    if (ui.taskFilter === 'today') {
      list = list.filter(t => (!t.dueDate || t.dueDate <= today) && !t.done || (t.done && t.dueDate === today));
    } else if (ui.taskFilter === 'upcoming') {
      list = list.filter(t => !t.done && t.dueDate && t.dueDate > today);
    } else if (ui.taskFilter === 'done') {
      list = list.filter(t => t.done);
    }

    if (ui.taskPriority !== 'all') {
      list = list.filter(t => t.priority === ui.taskPriority);
    }

    const prioOrder = { high: 0, medium: 1, low: 2 };
    list.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      const pa = prioOrder[a.priority] ?? 1;
      const pb = prioOrder[b.priority] ?? 1;
      if (pa !== pb) return pa - pb;
      return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
    });
    return list;
  }

  function renderTaskItemRow(t) {
    const today = toLocalDateStr();
    const isOverdue = !t.done && t.dueDate && t.dueDate < today;
    const subTotal = (t.subtasks || []).length;
    const subDone = (t.subtasks || []).filter(s => s.done).length;
    return `
      <div class="task-item ${t.done ? 'done' : ''}">
        <button class="check-btn prio-${escapeHtml(t.priority)} ${t.done ? 'checked' : ''}" data-action="toggle-task" data-id="${escapeHtml(t.id)}" type="button" aria-label="Toggle ${escapeHtml(t.title)}">
          ${ICONS.check}
        </button>
        <div class="task-body">
          <div class="task-title">${escapeHtml(t.title)}</div>
          <div class="task-meta">
            <span class="tag ${t.priority === 'high' ? 'tag-danger' : t.priority === 'medium' ? 'tag-amber' : 'tag-neutral'}">${escapeHtml(t.priority)}</span>
            ${t.source === 'google' ? `<span class="google-badge" title="Synced from Google Tasks">Google${t.googleListTitle ? ` · ${escapeHtml(t.googleListTitle)}` : ''}</span>` : ''}
            ${t.category && t.source !== 'google' ? `<span class="tag ${categoryTagClass(t.category)}">${escapeHtml(t.category)}</span>` : ''}
            ${t.dueDate ? `<span class="task-due ${isOverdue ? 'overdue' : ''}">${isOverdue ? 'Overdue · ' : ''}${escapeHtml(formatShortDate(t.dueDate))}</span>` : ''}
            ${subTotal ? `<span class="subtask-preview">${subDone}/${subTotal} subtasks</span>` : ''}
          </div>
          ${t.notes ? `<div class="task-notes">${escapeHtml(t.notes)}</div>` : ''}
        </div>
        <div class="item-actions">
          <button class="icon-btn icon-btn-xs" data-action="edit-task" data-id="${escapeHtml(t.id)}" title="Edit" type="button">${ICONS.edit}</button>
          <button class="icon-btn icon-btn-xs" data-action="delete-task" data-id="${escapeHtml(t.id)}" title="Delete" type="button">${ICONS.trash}</button>
        </div>
      </div>
    `;
  }

  function renderTasksCard(compact = true) {
    const tk = getTaskStats();
    const list = getFilteredTasks();
    const shown = compact ? list.slice(0, 8) : list;

    const layoutToggle = compact ? '' : `
      <button class="btn btn-secondary btn-sm" data-action="toggle-task-layout" type="button">
        ${ui.taskLayout === 'list' ? 'Board view' : 'List view'}
      </button>
    `;

    let bodyHtml = '';
    if (!compact && ui.taskLayout === 'board') {
      const cols = [
        { key: 'todo', label: 'To Do', items: state.tasks.filter(t => !t.done && t.status !== 'in_progress') },
        { key: 'in_progress', label: 'In Progress', items: state.tasks.filter(t => !t.done && t.status === 'in_progress') },
        { key: 'done', label: 'Done', items: state.tasks.filter(t => t.done) }
      ];
      bodyHtml = `
        <div class="kanban-grid">
          ${cols.map(col => `
            <div class="kanban-col">
              <div class="kanban-col-head">
                <span class="kanban-col-title">${col.label}</span>
                <span class="tab-badge">${col.items.length}</span>
              </div>
              ${col.items.length ? col.items.map(t => `
                <div class="kanban-card">
                  <div class="task-title" style="${t.done ? 'text-decoration:line-through;color:var(--text-muted);' : ''}">${escapeHtml(t.title)}</div>
                  <div class="task-meta">
                    <span class="tag ${t.priority === 'high' ? 'tag-danger' : t.priority === 'medium' ? 'tag-amber' : 'tag-neutral'}">${escapeHtml(t.priority)}</span>
                    ${t.dueDate ? `<span>${escapeHtml(formatShortDate(t.dueDate))}</span>` : ''}
                  </div>
                  <div class="kanban-card-actions">
                    <div style="display:flex;gap:4px;">
                      ${col.key !== 'todo' ? `<button class="btn btn-ghost" style="padding:3px 6px;font-size:11px;" data-action="move-task" data-id="${escapeHtml(t.id)}" data-status="${col.key === 'done' ? 'in_progress' : 'todo'}" type="button">${ICONS.arrowLeft} Back</button>` : ''}
                      ${col.key !== 'done' ? `<button class="btn btn-ghost" style="padding:3px 6px;font-size:11px;" data-action="move-task" data-id="${escapeHtml(t.id)}" data-status="${col.key === 'todo' ? 'in_progress' : 'done'}" type="button">${col.key === 'todo' ? 'Start' : 'Done'} ${ICONS.arrowRight}</button>` : ''}
                    </div>
                    <button class="icon-btn icon-btn-xs" data-action="edit-task" data-id="${escapeHtml(t.id)}" title="Edit" type="button">${ICONS.edit}</button>
                  </div>
                </div>
              `).join('') : `<div class="empty-state" style="padding:18px 8px;">Empty</div>`}
            </div>
          `).join('')}
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="task-list">
          ${shown.length ? shown.map(renderTaskItemRow).join('') : `<div class="empty-state"><strong>No tasks match this view</strong>Use the box above to add a task.</div>`}
        </div>
        ${compact && list.length > shown.length ? `<div style="margin-top:8px;text-align:center;"><button class="link-btn" data-nav="tasks" type="button">View all ${list.length} tasks</button></div>` : ''}
      `;
    }

    return `
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon slate">${ICONS.checkSquare}</span>
            <div>
              <h2 class="card-title">To-Do List & Tasks</h2>
              <p class="card-subtitle">${tk.activeCount} open · ${tk.doneCount} completed</p>
            </div>
          </div>
          <div class="card-actions">
            ${layoutToggle}
            <button class="btn btn-secondary btn-sm" data-action="open-add-task" type="button">${ICONS.plus} Details</button>
            ${compact ? `<button class="link-btn" data-nav="tasks" type="button">Manage</button>` : ''}
          </div>
        </div>

        <form class="inline-add" data-form="quick-task">
          <input type="text" name="title" placeholder="Quick add task and press Enter..." autocomplete="off" required />
          <select name="priority" class="inline-select" aria-label="Task priority">
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="low">Low</option>
          </select>
          <button class="btn btn-primary btn-sm" type="submit">Add</button>
        </form>

        <div class="pill-row">
          ${[
            ['today', 'Today'],
            ['upcoming', 'Upcoming'],
            ['all', 'All'],
            ['done', 'Done']
          ].map(([k, label]) => `
            <button class="filter-pill ${ui.taskFilter === k ? 'active' : ''}" data-action="filter-task" data-value="${k}" type="button">${label}</button>
          `).join('')}
          ${compact ? '' : `
            <span style="width:1px;height:16px;background:var(--border);margin:0 4px;"></span>
            ${['all', 'high', 'medium', 'low'].map(p => `
              <button class="filter-pill ${ui.taskPriority === p ? 'active' : ''}" data-action="filter-task-prio" data-value="${p}" type="button">${p === 'all' ? 'Any priority' : p}</button>
            `).join('')}
          `}
        </div>

        ${bodyHtml}
      </section>
    `;
  }

  function renderHealthCard(compact = true) {
    const hl = getHealthStats();
    const today = toLocalDateStr();
    const moodLabels = { 1: 'Low', 2: 'Tired', 3: 'Steady', 4: 'Good', 5: 'Great' };

    const waterDrops = Array.from({ length: state.waterGoal || 8 }, (_, i) => `
      <button class="water-drop ${i < state.water ? 'filled' : ''}" data-action="set-water" data-value="${i + 1 === state.water ? i : i + 1}" title="Water glass ${i + 1}" type="button" aria-label="Water glass ${i + 1}">
        ${ICONS.drop}
      </button>
    `).join('');

    const sparkDays = [];
    for (let i = 6; i >= 0; i--) {
      const ds = addDays(today, -i);
      const dt = parseLocalDate(ds);
      const pct = i === 0 ? hl.pct : (state.healthHistory[ds] ?? 0);
      sparkDays.push({
        label: dt.toLocaleDateString(undefined, { weekday: 'narrow' }),
        pct,
        isToday: i === 0,
        title: `${formatShortDate(ds)}: ${pct}%`
      });
    }

    const itemsHtml = state.health.length ? state.health.map(h => `
      <div class="health-item ${h.done ? 'done' : ''}">
        <button class="check-btn round ${h.done ? 'checked' : ''}" data-action="toggle-health" data-id="${escapeHtml(h.id)}" type="button" aria-label="Toggle ${escapeHtml(h.title)}">
          ${ICONS.check}
        </button>
        <div class="health-body">
          <span class="health-title">${escapeHtml(h.title)}</span>
          <span style="display:flex;align-items:center;gap:6px;">
            ${h.target ? `<span class="health-target">${escapeHtml(h.target)}</span>` : ''}
            <span class="tag ${categoryTagClass(h.category)}">${escapeHtml(h.category || 'Health')}</span>
          </span>
        </div>
        <div class="item-actions">
          <button class="icon-btn icon-btn-xs" data-action="edit-health" data-id="${escapeHtml(h.id)}" title="Edit" type="button">${ICONS.edit}</button>
          <button class="icon-btn icon-btn-xs" data-action="delete-health" data-id="${escapeHtml(h.id)}" title="Delete" type="button">${ICONS.trash}</button>
        </div>
      </div>
    `).join('') : `<div class="empty-state"><strong>No daily habits yet</strong>Add water, movement, sleep, or nutrition habits.</div>`;

    return `
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon amber">${ICONS.heart}</span>
            <div>
              <h2 class="card-title">Daily Health Checklist</h2>
              <p class="card-subtitle">${hl.done}/${hl.total} habits · ${state.healthStreak || 0}-day streak</p>
            </div>
          </div>
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm" data-action="open-add-health" type="button">${ICONS.plus} Habit</button>
            ${compact ? `<button class="link-btn" data-nav="health" type="button">History</button>` : ''}
          </div>
        </div>

        <div class="health-widgets">
          <div class="mini-widget">
            <div class="mini-widget-head">
              <span>Hydration</span>
              <span style="font-variant-numeric:tabular-nums;">${state.water} / ${state.waterGoal} glasses</span>
            </div>
            <div class="water-grid">${waterDrops}</div>
          </div>
          <div class="mini-widget">
            <div class="mini-widget-head">
              <span>Energy & Mood</span>
              <span>${state.mood ? moodLabels[state.mood] : 'Check in'}</span>
            </div>
            <div class="mood-row">
              ${[1, 2, 3, 4, 5].map(n => `
                <button class="mood-btn ${state.mood === n ? 'selected' : ''}" data-action="set-mood" data-value="${n}" title="${moodLabels[n]}" type="button">${n}</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="health-list">${itemsHtml}</div>

        <div class="spark-strip">
          <span class="spark-label">7-day consistency</span>
          <div class="spark-bars">
            ${sparkDays.map(d => `
              <div class="spark-col ${d.isToday ? 'today' : ''}" title="${escapeHtml(d.title)}">
                <div class="spark-track"><div class="spark-fill" style="height:${d.pct}%"></div></div>
                <span class="spark-day">${escapeHtml(d.label)}</span>
              </div>
            `).join('')}
          </div>
        </div>
      </section>
    `;
  }

  function renderRemindersCard(compact = true) {
    const now = new Date();
    const sorted = [...state.reminders].sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (a.dueAt || '').localeCompare(b.dueAt || '');
    });

    const filtered = sorted.filter(r => {
      if (compact) return !r.done;
      if (ui.reminderFilter === 'active') return !r.done;
      if (ui.reminderFilter === 'overdue') return !r.done && parseLocalDateTime(r.dueAt) < now;
      return r.done;
    });

    const shown = compact ? filtered.slice(0, 6) : filtered;
    const rmStats = getReminderStats();

    const rowsHtml = shown.length ? shown.map(r => {
      const dt = parseLocalDateTime(r.dueAt);
      const isOverdue = !r.done && dt && dt < now;
      return `
        <div class="reminder-item ${isOverdue ? 'overdue' : ''} ${r.done ? 'done' : ''}">
          <button class="check-btn round ${r.done ? 'checked' : ''}" data-action="toggle-reminder" data-id="${escapeHtml(r.id)}" type="button" aria-label="Complete ${escapeHtml(r.title)}">
            ${ICONS.check}
          </button>
          <div class="reminder-body">
            <div class="reminder-title">
              ${r.pinned ? `<span class="pin-icon" title="Pinned">${ICONS.pin}</span>` : ''}
              <span class="reminder-title-text">${escapeHtml(r.title)}</span>
              ${r.repeat && r.repeat !== 'none' ? `<span class="tag tag-neutral">${ICONS.repeat} ${escapeHtml(r.repeat)}</span>` : ''}
            </div>
            <div class="reminder-meta">
              <span>${escapeHtml(formatRelativeDateTime(r.dueAt))}</span>
              ${r.notes ? `<span>· ${escapeHtml(r.notes)}</span>` : ''}
            </div>
          </div>
          <div class="item-actions">
            ${!r.done ? `<button class="icon-btn icon-btn-xs" data-action="snooze-reminder" data-id="${escapeHtml(r.id)}" title="Snooze +1 hour" type="button">${ICONS.snooze}</button>` : ''}
            <button class="icon-btn icon-btn-xs" data-action="edit-reminder" data-id="${escapeHtml(r.id)}" title="Edit" type="button">${ICONS.edit}</button>
            <button class="icon-btn icon-btn-xs" data-action="delete-reminder" data-id="${escapeHtml(r.id)}" title="Delete" type="button">${ICONS.trash}</button>
          </div>
        </div>
      `;
    }).join('') : `<div class="empty-state"><strong>All clear</strong>No reminders in this view.</div>`;

    return `
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon danger">${ICONS.bell}</span>
            <div>
              <h2 class="card-title">Reminders</h2>
              <p class="card-subtitle">${rmStats.activeCount} active${rmStats.overdueCount ? ` · ${rmStats.overdueCount} overdue` : ''}</p>
            </div>
          </div>
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm" data-action="open-add-reminder" type="button">${ICONS.plus} Reminder</button>
            ${compact ? `<button class="link-btn" data-nav="reminders" type="button">All</button>` : ''}
          </div>
        </div>

        ${compact ? '' : `
          <div class="pill-row">
            ${[['active', 'Active'], ['overdue', 'Overdue'], ['done', 'Completed']].map(([k, l]) => `
              <button class="filter-pill ${ui.reminderFilter === k ? 'active' : ''}" data-action="filter-reminder" data-value="${k}" type="button">${l}</button>
            `).join('')}
          </div>
        `}

        <div class="reminder-list">${rowsHtml}</div>
      </section>
    `;
  }

  function renderGoalsCard(compact = true) {
    const gl = getGoalStats();
    const categories = ['all', ...new Set(state.goals.map(g => g.category).filter(Boolean))];
    const list = state.goals.filter(g => compact || ui.goalFilter === 'all' || g.category === ui.goalFilter);

    const cardsHtml = list.length ? list.map(g => {
      const pct = Math.max(0, Math.min(100, Number(g.progress) || 0));
      const color = g.color || 'sage';
      const milestones = Array.isArray(g.milestones) ? g.milestones : [];
      const shownMs = compact ? milestones.slice(0, 3) : milestones;

      return `
        <article class="goal-card">
          <div class="goal-head">
            <div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="tag ${categoryTagClass(g.category)}">${escapeHtml(g.category || 'Personal')}</span>
                ${g.quarter ? `<span class="tag tag-neutral">${escapeHtml(g.quarter)}</span>` : ''}
              </div>
              <h3 class="goal-title">${escapeHtml(g.title)}</h3>
            </div>
            <div style="display:flex;gap:2px;">
              <button class="icon-btn icon-btn-xs" data-action="edit-goal" data-id="${escapeHtml(g.id)}" title="Edit goal" type="button">${ICONS.edit}</button>
              <button class="icon-btn icon-btn-xs" data-action="delete-goal" data-id="${escapeHtml(g.id)}" title="Delete goal" type="button">${ICONS.trash}</button>
            </div>
          </div>
          ${g.description ? `<p class="goal-desc">${escapeHtml(g.description)}</p>` : ''}
          <div>
            <div class="goal-progress-row" style="margin-bottom:5px;">
              <span>${g.targetDate ? `Target ${escapeHtml(formatShortDate(g.targetDate))}` : 'Ongoing'}</span>
              <span class="goal-progress-pct">${pct}%</span>
            </div>
            <div class="progress-bar">
              <div class="progress-fill ${color === 'sage' ? '' : color}" style="width:${pct}%"></div>
            </div>
          </div>
          ${shownMs.length ? `
            <div class="milestone-list">
              ${shownMs.map(ms => `
                <button class="milestone-item ${ms.done ? 'done' : ''}" data-action="toggle-milestone" data-goal-id="${escapeHtml(g.id)}" data-ms-id="${escapeHtml(ms.id)}" type="button">
                  <span class="check-btn round ${ms.done ? 'checked' : ''}" style="width:15px;height:15px;margin-top:0;">${ICONS.check}</span>
                  <span>${escapeHtml(ms.text)}</span>
                </button>
              `).join('')}
              ${compact && milestones.length > shownMs.length ? `<span class="small muted">+${milestones.length - shownMs.length} more milestones</span>` : ''}
            </div>
          ` : `
            <div style="display:flex;gap:6px;padding-top:4px;">
              <button class="btn btn-secondary btn-sm" style="height:26px;font-size:11.5px;" data-action="bump-goal" data-id="${escapeHtml(g.id)}" data-delta="10" type="button">+10% progress</button>
            </div>
          `}
        </article>
      `;
    }).join('') : `<div class="empty-state" style="grid-column:1/-1;"><strong>No long-term goals yet</strong>Add your personal 2027 goals and break them into milestones.</div>`;

    return `
      <section class="card">
        <div class="card-header">
          <div class="card-title-group">
            <span class="card-icon plum">${ICONS.target}</span>
            <div>
              <h2 class="card-title">Long-Term Personal Goals</h2>
              <p class="card-subtitle">${gl.total} active goals · ${gl.avg}% average progress</p>
            </div>
          </div>
          <div class="card-actions">
            <button class="btn btn-secondary btn-sm" data-action="open-add-goal" type="button">${ICONS.plus} Goal</button>
            ${compact ? `<button class="link-btn" data-nav="goals" type="button">Manage all</button>` : ''}
          </div>
        </div>
        ${compact || categories.length <= 2 ? '' : `
          <div class="pill-row">
            ${categories.map(cat => `
              <button class="filter-pill ${ui.goalFilter === cat ? 'active' : ''}" data-action="filter-goal" data-value="${escapeHtml(cat)}" type="button">${cat === 'all' ? 'All goals' : escapeHtml(cat)}</button>
            `).join('')}
          </div>
        `}
        <div class="goals-grid">${cardsHtml}</div>
      </section>
    `;
  }

  function renderFocusTimerCard() {
    const mins = Math.floor(timer.secondsLeft / 60);
    const secs = timer.secondsLeft % 60;
    const formatted = `${pad2(mins)}:${pad2(secs)}`;
    const r = 74;
    const c = 2 * Math.PI * r;
    const pct = timer.duration ? (timer.secondsLeft / timer.duration) : 0;
    const offset = c * (1 - pct);

    return `
      <aside class="timer-card">
        <div>
          <h3 class="card-title" style="margin-bottom:2px;">Focus Timer</h3>
          <p class="card-subtitle">${escapeHtml(timer.label)}</p>
        </div>
        <div class="timer-ring">
          <svg width="168" height="168" viewBox="0 0 168 168">
            <circle class="timer-ring-bg" cx="84" cy="84" r="${r}"></circle>
            <circle class="timer-ring-fg" cx="84" cy="84" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
          </svg>
          <div class="timer-readout">
            <span class="timer-time" id="timer-display">${formatted}</span>
            <span class="timer-phase">${timer.running ? 'Focusing' : timer.secondsLeft === 0 ? 'Complete' : 'Ready'}</span>
          </div>
        </div>
        <div class="timer-presets">
          ${[5, 15, 25, 50].map(m => `
            <button class="filter-pill ${timer.duration === m * 60 ? 'active' : ''}" data-action="set-timer-preset" data-minutes="${m}" type="button">${m}m</button>
          `).join('')}
        </div>
        <div class="timer-controls">
          <button class="btn btn-primary" data-action="toggle-timer" type="button">${timer.running ? 'Pause' : 'Start Focus'}</button>
          <button class="btn btn-secondary" data-action="reset-timer" type="button">Reset</button>
        </div>
      </aside>
    `;
  }

  function renderHealthHistoryAside() {
    const today = toLocalDateStr();
    const rows = [];
    const hl = getHealthStats();
    for (let i = 0; i < 14; i++) {
      const ds = addDays(today, -i);
      const pct = i === 0 ? hl.pct : (state.healthHistory[ds] ?? null);
      rows.push({ label: formatShortDate(ds), pct, isToday: i === 0 });
    }
    return `
      <aside class="card">
        <div class="card-header" style="margin-bottom:10px;">
          <div>
            <h3 class="card-title">14-Day Log</h3>
            <p class="card-subtitle">Daily completion percentage</p>
          </div>
          <span class="tag tag-sage">${state.healthStreak || 0}d streak</span>
        </div>
        <div class="stack-sm">
          ${rows.map(r => `
            <div style="display:grid;grid-template-columns:76px 1fr 38px;align-items:center;gap:8px;font-size:12px;">
              <span class="${r.isToday ? '' : 'muted'}" style="${r.isToday ? 'font-weight:600;' : ''}">${escapeHtml(r.label)}</span>
              <div class="progress-bar" style="height:6px;">
                <div class="progress-fill" style="width:${r.pct ?? 0}%;opacity:${r.pct === null ? 0.25 : 1};"></div>
              </div>
              <span style="text-align:right;font-variant-numeric:tabular-nums;" class="${r.pct === null ? 'muted' : ''}">${r.pct === null ? '—' : `${r.pct}%`}</span>
            </div>
          `).join('')}
        </div>
      </aside>
    `;
  }

  // ------------------------------------------------------------------------
  // Main Render
  // ------------------------------------------------------------------------
  function render() {
    updateNavBadges();
    const main = document.getElementById('app-main');
    if (!main) return;

    if (ui.view === 'overview') {
      main.innerHTML = `
        ${renderMetricsStrip()}
        <div class="bento-grid">
          <div class="bento-col">
            ${renderRoutineCard(true)}
            ${renderTasksCard(true)}
          </div>
          <div class="bento-col">
            ${renderHealthCard(true)}
            ${renderRemindersCard(true)}
          </div>
        </div>
        ${renderGoalsCard(true)}
      `;
    } else if (ui.view === 'routine') {
      const upcomingEvents = getUpcomingGoogleEvents(10);
      const upcomingHtml = upcomingEvents.length ? `
        <aside class="card" style="margin-top:16px;">
          <div class="card-header" style="margin-bottom:8px;">
            <div>
              <h3 class="card-title">Upcoming Events</h3>
              <p class="card-subtitle">Next ${state.google.calendarDays || 7} days from Google Calendar</p>
            </div>
            <button class="link-btn" data-action="open-google-sync" type="button">Sync settings</button>
          </div>
          <div>
            ${upcomingEvents.map(ev => {
              const dt = new Date(ev.start);
              const dateLabel = formatShortDate(toLocalDateStr(dt));
              const timeLabel = ev.allDay ? 'All day' : `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
              return `
                <div class="upcoming-ev-row">
                  <div style="min-width:0;">
                    <div style="font-weight:500;">${escapeHtml(ev.title)}</div>
                    ${ev.calendarName ? `<div class="muted" style="font-size:11px;">${escapeHtml(ev.calendarName)}</div>` : ''}
                  </div>
                  <span class="upcoming-ev-time">${escapeHtml(dateLabel)} · ${escapeHtml(timeLabel)}</span>
                </div>
              `;
            }).join('')}
          </div>
        </aside>
      ` : '';
      main.innerHTML = `
        <div class="split-view">
          ${renderRoutineCard(false)}
          <div>
            ${renderFocusTimerCard()}
            ${upcomingHtml}
          </div>
        </div>
      `;
    } else if (ui.view === 'tasks') {
      main.innerHTML = renderTasksCard(false);
    } else if (ui.view === 'health') {
      main.innerHTML = `
        <div class="split-view">
          ${renderHealthCard(false)}
          ${renderHealthHistoryAside()}
        </div>
      `;
    } else if (ui.view === 'goals') {
      main.innerHTML = renderGoalsCard(false);
    } else if (ui.view === 'reminders') {
      main.innerHTML = renderRemindersCard(false);
    }

    updateFocusPill();
  }

  // ------------------------------------------------------------------------
  // Focus Timer Controls
  // ------------------------------------------------------------------------
  function updateFocusPill() {
    const pill = document.getElementById('btn-focus-pill');
    const timeEl = document.getElementById('focus-pill-time');
    if (!pill || !timeEl) return;
    const show = timer.running || (timer.secondsLeft > 0 && timer.secondsLeft < timer.duration);
    pill.classList.toggle('hidden', !show);
    const mins = Math.floor(timer.secondsLeft / 60);
    const secs = timer.secondsLeft % 60;
    timeEl.textContent = `${pad2(mins)}:${pad2(secs)}`;
  }

  function playGentleChime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.7);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.75);
    } catch {
      // silent fallback
    }
  }

  function startTimer() {
    if (timer.running) return;
    if (timer.secondsLeft <= 0) timer.secondsLeft = timer.duration;
    timer.running = true;
    timer.intervalId = setInterval(() => {
      timer.secondsLeft -= 1;
      if (timer.secondsLeft <= 0) {
        timer.secondsLeft = 0;
        pauseTimer();
        playGentleChime();
        showToast(`Focus session complete: ${timer.label}`);
      }
      const disp = document.getElementById('timer-display');
      if (disp) {
        const m = Math.floor(timer.secondsLeft / 60);
        const s = timer.secondsLeft % 60;
        disp.textContent = `${pad2(m)}:${pad2(s)}`;
        // update ring
        const fg = document.querySelector('.timer-ring-fg');
        if (fg) {
          const c = 2 * Math.PI * 74;
          fg.setAttribute('stroke-dashoffset', String(c * (1 - (timer.secondsLeft / timer.duration))));
        }
      }
      updateFocusPill();
    }, 1000);
    render();
  }

  function pauseTimer() {
    timer.running = false;
    if (timer.intervalId) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
    }
    updateFocusPill();
  }

  function resetTimer(minutes = null) {
    pauseTimer();
    if (minutes !== null) timer.duration = minutes * 60;
    timer.secondsLeft = timer.duration;
    render();
  }

  // ------------------------------------------------------------------------
  // Toast Notifications (with Undo)
  // ------------------------------------------------------------------------
  function showToast(message, undoFn = null) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;

    if (undoFn) {
      undoBuffer = undoFn;
      const btn = document.createElement('button');
      btn.className = 'toast-undo';
      btn.type = 'button';
      btn.textContent = 'Undo';
      btn.addEventListener('click', () => {
        if (undoFn) {
          undoFn();
          saveState();
          render();
          toast.remove();
        }
      });
      toast.appendChild(btn);
    }

    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, undoFn ? 4500 : 2800);
  }

  // ------------------------------------------------------------------------
  // Modal System (Quick Add & CRUD Forms)
  // ------------------------------------------------------------------------
  const modalBackdrop = document.getElementById('modal-backdrop');
  const modalTitle = document.getElementById('modal-title');
  const modalBody = document.getElementById('modal-body');

  function openModal(title, html) {
    modalTitle.textContent = title;
    modalBody.innerHTML = html;
    modalBackdrop.classList.remove('hidden');
    modalBackdrop.setAttribute('aria-hidden', 'false');
    const firstInput = modalBody.querySelector('input, select, textarea');
    if (firstInput) setTimeout(() => firstInput.focus(), 40);
  }

  function closeModal() {
    modalBackdrop.classList.add('hidden');
    modalBackdrop.setAttribute('aria-hidden', 'true');
    modalBody.innerHTML = '';
  }

  function openQuickAddPicker() {
    openModal('Quick Add', `
      <div class="quick-add-grid">
        <button class="quick-add-tile" data-action="open-add-task" type="button">
          <span class="card-icon slate">${ICONS.checkSquare}</span>
          <strong>New Task</strong>
          <span>To-do with priority & due date</span>
        </button>
        <button class="quick-add-tile" data-action="open-add-routine" type="button">
          <span class="card-icon sage">${ICONS.clock}</span>
          <strong>Work Routine Block</strong>
          <span>Time-blocked daily schedule item</span>
        </button>
        <button class="quick-add-tile" data-action="open-add-health" type="button">
          <span class="card-icon amber">${ICONS.heart}</span>
          <strong>Health Habit</strong>
          <span>Daily wellness checklist item</span>
        </button>
        <button class="quick-add-tile" data-action="open-add-goal" type="button">
          <span class="card-icon plum">${ICONS.target}</span>
          <strong>Personal Goal</strong>
          <span>Long-term goal with milestones</span>
        </button>
        <button class="quick-add-tile" data-action="open-add-reminder" style="grid-column:1/-1;" type="button">
          <span class="card-icon danger">${ICONS.bell}</span>
          <strong>Reminder</strong>
          <span>Timed alert with optional repeat schedule</span>
        </button>
      </div>
    `);
  }

  function openRoutineModal(item = null) {
    const isEdit = Boolean(item);
    openModal(isEdit ? 'Edit Routine Block' : 'Add Work Routine Block', `
      <form class="form-stack" id="modal-form">
        <div class="field">
          <label for="f-title">Block title</label>
          <input id="f-title" name="title" type="text" value="${escapeHtml(item?.title || '')}" placeholder="e.g., Deep work sprint" required />
        </div>
        <div class="form-row">
          <div class="field">
            <label for="f-time">Start time</label>
            <input id="f-time" name="time" type="time" value="${escapeHtml(item?.time || '09:00')}" required />
          </div>
          <div class="field">
            <label for="f-duration">Duration (min)</label>
            <input id="f-duration" name="duration" type="number" min="5" max="480" step="5" value="${Number(item?.duration) || 45}" required />
          </div>
        </div>
        <div class="field">
          <label for="f-category">Category</label>
          <select id="f-category" name="category">
            ${['Deep Work', 'Meeting', 'Admin', 'Break', 'Review'].map(c => `<option value="${c}" ${(item?.category || 'Deep Work') === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="f-notes">Notes (optional)</label>
          <textarea id="f-notes" name="notes" placeholder="Context, prep steps, or focus rules...">${escapeHtml(item?.notes || '')}</textarea>
        </div>
        <div class="form-footer ${isEdit ? 'form-footer-split' : ''}">
          ${isEdit ? `<button class="btn btn-danger" type="button" id="modal-delete">Delete</button>` : ''}
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" type="button" data-action="close-modal">Cancel</button>
            <button class="btn btn-primary" type="submit">${isEdit ? 'Save changes' : 'Add block'}</button>
          </div>
        </div>
      </form>
    `);

    modalBody.querySelector('#modal-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = {
        title: String(fd.get('title')).trim(),
        time: String(fd.get('time') || '09:00'),
        duration: Math.max(5, Number(fd.get('duration')) || 30),
        category: String(fd.get('category') || 'Deep Work'),
        notes: String(fd.get('notes') || '').trim()
      };
      if (!data.title) return;
      if (isEdit) {
        Object.assign(item, data);
        showToast('Routine block updated');
      } else {
        state.routine.push({ id: uid('rt'), ...data, done: false });
        showToast('Routine block added');
      }
      saveState();
      closeModal();
      render();
    });

    const delBtn = modalBody.querySelector('#modal-delete');
    if (delBtn) delBtn.addEventListener('click', () => {
      deleteItem('routine', item.id, 'Routine block removed');
      closeModal();
    });
  }

  function openTaskModal(item = null) {
    const isEdit = Boolean(item);
    const subtasksText = (item?.subtasks || []).map(s => `${s.done ? '[x] ' : ''}${s.text}`).join('\n');
    openModal(isEdit ? 'Edit Task' : 'New Task', `
      <form class="form-stack" id="modal-form">
        <div class="field">
          <label for="f-title">Task</label>
          <input id="f-title" name="title" type="text" value="${escapeHtml(item?.title || '')}" placeholder="What needs to get done?" required />
        </div>
        <div class="form-row">
          <div class="field">
            <label for="f-priority">Priority</label>
            <select id="f-priority" name="priority">
              ${['high', 'medium', 'low'].map(p => `<option value="${p}" ${(item?.priority || 'medium') === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="f-due">Due date</label>
            <input id="f-due" name="dueDate" type="date" value="${escapeHtml(item?.dueDate ?? toLocalDateStr())}" />
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="f-cat">Category</label>
            <select id="f-cat" name="category">
              ${['Work', 'Personal', 'Health', 'Finance', 'Learning', 'Errands'].map(c => `<option value="${c}" ${(item?.category || 'Work') === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="f-status">Status</label>
            <select id="f-status" name="status">
              <option value="todo" ${(!item?.done && item?.status !== 'in_progress') ? 'selected' : ''}>To Do</option>
              <option value="in_progress" ${(!item?.done && item?.status === 'in_progress') ? 'selected' : ''}>In Progress</option>
              <option value="done" ${item?.done ? 'selected' : ''}>Done</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="f-notes">Notes (optional)</label>
          <textarea id="f-notes" name="notes" placeholder="Links, details, or context...">${escapeHtml(item?.notes || '')}</textarea>
        </div>
        <div class="field">
          <label for="f-subtasks">Subtasks (one per line, prefix [x] if done)</label>
          <textarea id="f-subtasks" name="subtasks" placeholder="Outline draft&#10;[x] Gather data">${escapeHtml(subtasksText)}</textarea>
        </div>
        <div class="form-footer ${isEdit ? 'form-footer-split' : ''}">
          ${isEdit ? `<button class="btn btn-danger" type="button" id="modal-delete">Delete</button>` : ''}
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" type="button" data-action="close-modal">Cancel</button>
            <button class="btn btn-primary" type="submit">${isEdit ? 'Save task' : 'Create task'}</button>
          </div>
        </div>
      </form>
    `);

    modalBody.querySelector('#modal-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const statusVal = String(fd.get('status') || 'todo');
      const rawSubs = String(fd.get('subtasks') || '').split('\n').map(l => l.trim()).filter(Boolean);
      const subtasks = rawSubs.map(line => {
        const done = /^\[x\]/i.test(line);
        const text = line.replace(/^\[[ x]\]\s*/i, '').trim();
        return { id: uid('st'), text, done };
      }).filter(s => s.text);

      const data = {
        title: String(fd.get('title')).trim(),
        priority: String(fd.get('priority') || 'medium'),
        dueDate: String(fd.get('dueDate') || ''),
        category: String(fd.get('category') || 'Work'),
        status: statusVal,
        done: statusVal === 'done',
        notes: String(fd.get('notes') || '').trim(),
        subtasks
      };
      if (!data.title) return;
      if (isEdit) {
        Object.assign(item, data);
        showToast('Task updated');
      } else {
        state.tasks.unshift({ id: uid('tk'), ...data });
        showToast('Task added');
      }
      saveState();
      closeModal();
      render();
    });

    const delBtn = modalBody.querySelector('#modal-delete');
    if (delBtn) delBtn.addEventListener('click', () => {
      deleteItem('tasks', item.id, 'Task deleted');
      closeModal();
    });
  }

  function openHealthModal(item = null) {
    const isEdit = Boolean(item);
    openModal(isEdit ? 'Edit Health Habit' : 'Add Health Habit', `
      <form class="form-stack" id="modal-form">
        <div class="field">
          <label for="f-title">Habit</label>
          <input id="f-title" name="title" type="text" value="${escapeHtml(item?.title || '')}" placeholder="e.g., 20-minute outdoor walk" required />
        </div>
        <div class="form-row">
          <div class="field">
            <label for="f-target">Target (optional)</label>
            <input id="f-target" name="target" type="text" value="${escapeHtml(item?.target || '')}" placeholder="e.g., 20 min / 8k steps" />
          </div>
          <div class="field">
            <label for="f-category">Category</label>
            <select id="f-category" name="category">
              ${['Movement', 'Nutrition', 'Sleep', 'Recovery', 'Wellness'].map(c => `<option value="${c}" ${(item?.category || 'Movement') === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-footer ${isEdit ? 'form-footer-split' : ''}">
          ${isEdit ? `<button class="btn btn-danger" type="button" id="modal-delete">Delete</button>` : ''}
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" type="button" data-action="close-modal">Cancel</button>
            <button class="btn btn-primary" type="submit">${isEdit ? 'Save habit' : 'Add habit'}</button>
          </div>
        </div>
      </form>
    `);

    modalBody.querySelector('#modal-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = {
        title: String(fd.get('title')).trim(),
        target: String(fd.get('target') || '').trim(),
        category: String(fd.get('category') || 'Wellness')
      };
      if (!data.title) return;
      if (isEdit) {
        Object.assign(item, data);
        showToast('Health habit updated');
      } else {
        state.health.push({ id: uid('hl'), ...data, done: false });
        showToast('Health habit added');
      }
      saveState();
      closeModal();
      render();
    });

    const delBtn = modalBody.querySelector('#modal-delete');
    if (delBtn) delBtn.addEventListener('click', () => {
      deleteItem('health', item.id, 'Health habit removed');
      closeModal();
    });
  }

  function openGoalModal(item = null) {
    const isEdit = Boolean(item);
    const msText = (item?.milestones || []).map(m => `${m.done ? '[x] ' : ''}${m.text}`).join('\n');
    openModal(isEdit ? 'Edit Personal Goal' : 'New Long-Term Goal', `
      <form class="form-stack" id="modal-form">
        <div class="field">
          <label for="f-title">Goal title</label>
          <input id="f-title" name="title" type="text" value="${escapeHtml(item?.title || '')}" placeholder="e.g., Speak conversational Japanese" required />
        </div>
        <div class="form-row">
          <div class="field">
            <label for="f-category">Category</label>
            <select id="f-category" name="category">
              ${['Health', 'Career', 'Finance', 'Learning', 'Personal', 'Relationships'].map(c => `<option value="${c}" ${(item?.category || 'Personal') === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="f-color">Accent color</label>
            <select id="f-color" name="color">
              ${[['sage', 'Sage'], ['slate', 'Slate'], ['amber', 'Amber'], ['plum', 'Plum']].map(([v, l]) => `<option value="${v}" ${(item?.color || 'sage') === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="f-targetDate">Target date</label>
            <input id="f-targetDate" name="targetDate" type="date" value="${escapeHtml(item?.targetDate || '2027-12-31')}" />
          </div>
          <div class="field">
            <label for="f-quarter">Timeframe label</label>
            <input id="f-quarter" name="quarter" type="text" value="${escapeHtml(item?.quarter || '2027')}" placeholder="e.g., Q2 2027" />
          </div>
        </div>
        <div class="field">
          <label for="f-progress">Manual progress (%) — auto-calculated if milestones exist</label>
          <input id="f-progress" name="progress" type="number" min="0" max="100" value="${Number(item?.progress) || 0}" />
        </div>
        <div class="field">
          <label for="f-desc">Why this matters / notes</label>
          <textarea id="f-desc" name="description" placeholder="Describe success clearly...">${escapeHtml(item?.description || '')}</textarea>
        </div>
        <div class="field">
          <label for="f-ms">Milestones (one per line, prefix [x] if complete)</label>
          <textarea id="f-ms" name="milestones" placeholder="[x] Complete first step&#10;Hit halfway mark&#10;Finish goal">${escapeHtml(msText)}</textarea>
        </div>
        <div class="form-footer ${isEdit ? 'form-footer-split' : ''}">
          ${isEdit ? `<button class="btn btn-danger" type="button" id="modal-delete">Delete</button>` : ''}
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" type="button" data-action="close-modal">Cancel</button>
            <button class="btn btn-primary" type="submit">${isEdit ? 'Save goal' : 'Create goal'}</button>
          </div>
        </div>
      </form>
    `);

    modalBody.querySelector('#modal-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const rawMs = String(fd.get('milestones') || '').split('\n').map(l => l.trim()).filter(Boolean);
      const milestones = rawMs.map(line => {
        const done = /^\[x\]/i.test(line);
        const text = line.replace(/^\[[ x]\]\s*/i, '').trim();
        return { id: uid('ms'), text, done };
      }).filter(m => m.text);

      let progress = Math.max(0, Math.min(100, Number(fd.get('progress')) || 0));
      if (milestones.length) {
        progress = Math.round((milestones.filter(m => m.done).length / milestones.length) * 100);
      }

      const data = {
        title: String(fd.get('title')).trim(),
        category: String(fd.get('category') || 'Personal'),
        color: String(fd.get('color') || 'sage'),
        targetDate: String(fd.get('targetDate') || ''),
        quarter: String(fd.get('quarter') || '').trim(),
        description: String(fd.get('description') || '').trim(),
        milestones,
        progress
      };
      if (!data.title) return;
      if (isEdit) {
        Object.assign(item, data);
        showToast('Goal updated');
      } else {
        state.goals.push({ id: uid('gl'), ...data });
        showToast('Goal created');
      }
      saveState();
      closeModal();
      render();
    });

    const delBtn = modalBody.querySelector('#modal-delete');
    if (delBtn) delBtn.addEventListener('click', () => {
      deleteItem('goals', item.id, 'Goal deleted');
      closeModal();
    });
  }

  function openReminderModal(item = null) {
    const isEdit = Boolean(item);
    const defaultDt = toLocalDateTimeStr(new Date(Date.now() + 60 * 60 * 1000));
    openModal(isEdit ? 'Edit Reminder' : 'New Reminder', `
      <form class="form-stack" id="modal-form">
        <div class="field">
          <label for="f-title">Reminder</label>
          <input id="f-title" name="title" type="text" value="${escapeHtml(item?.title || '')}" placeholder="What should I remember?" required />
        </div>
        <div class="form-row">
          <div class="field">
            <label for="f-dueAt">Date & time</label>
            <input id="f-dueAt" name="dueAt" type="datetime-local" value="${escapeHtml(item?.dueAt || defaultDt)}" required />
          </div>
          <div class="field">
            <label for="f-repeat">Repeat</label>
            <select id="f-repeat" name="repeat">
              ${[['none', 'Does not repeat'], ['daily', 'Daily'], ['weekdays', 'Weekdays'], ['weekly', 'Weekly'], ['monthly', 'Monthly']].map(([v, l]) => `<option value="${v}" ${(item?.repeat || 'none') === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label for="f-notes">Notes (optional)</label>
          <textarea id="f-notes" name="notes" placeholder="Extra details...">${escapeHtml(item?.notes || '')}</textarea>
        </div>
        <label class="checkbox-row">
          <input type="checkbox" name="pinned" ${item?.pinned ? 'checked' : ''} />
          <span>Pin to top of reminders list</span>
        </label>
        <div class="form-footer ${isEdit ? 'form-footer-split' : ''}">
          ${isEdit ? `<button class="btn btn-danger" type="button" id="modal-delete">Delete</button>` : ''}
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" type="button" data-action="close-modal">Cancel</button>
            <button class="btn btn-primary" type="submit">${isEdit ? 'Save reminder' : 'Add reminder'}</button>
          </div>
        </div>
      </form>
    `);

    modalBody.querySelector('#modal-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = {
        title: String(fd.get('title')).trim(),
        dueAt: String(fd.get('dueAt') || defaultDt),
        repeat: String(fd.get('repeat') || 'none'),
        notes: String(fd.get('notes') || '').trim(),
        pinned: fd.get('pinned') === 'on'
      };
      if (!data.title) return;
      if (isEdit) {
        Object.assign(item, data);
        state.notifiedIds = state.notifiedIds.filter(id => id !== item.id);
        showToast('Reminder updated');
      } else {
        state.reminders.push({ id: uid('rm'), ...data, done: false });
        showToast('Reminder set');
      }
      saveState();
      closeModal();
      render();
    });

    const delBtn = modalBody.querySelector('#modal-delete');
    if (delBtn) delBtn.addEventListener('click', () => {
      deleteItem('reminders', item.id, 'Reminder deleted');
      closeModal();
    });
  }

  // ------------------------------------------------------------------------
  // Generic Undoable Delete
  // ------------------------------------------------------------------------
  function deleteItem(collection, id, message) {
    const arr = state[collection];
    const idx = arr.findIndex(x => x.id === id);
    if (idx === -1) return;
    const [removed] = arr.splice(idx, 1);
    saveState();
    render();
    showToast(message, () => {
      state[collection].splice(Math.min(idx, state[collection].length), 0, removed);
    });
  }

  // ------------------------------------------------------------------------
  // Command Palette / Global Search
  // ------------------------------------------------------------------------
  const cmdBackdrop = document.getElementById('cmd-backdrop');
  const cmdInput = document.getElementById('cmd-input');
  const cmdResults = document.getElementById('cmd-results');

  function openCmdPalette() {
    cmdBackdrop.classList.remove('hidden');
    cmdBackdrop.setAttribute('aria-hidden', 'false');
    cmdInput.value = '';
    ui.cmdIndex = 0;
    renderCmdResults('');
    setTimeout(() => cmdInput.focus(), 20);
  }

  function closeCmdPalette() {
    cmdBackdrop.classList.add('hidden');
    cmdBackdrop.setAttribute('aria-hidden', 'true');
  }

  function renderCmdResults(query) {
    const q = query.trim().toLowerCase();
    const groups = [];

    const quickActions = [
      { title: 'Sync Google Calendar & Tasks', sub: 'Integration', run: () => openGoogleSyncModal() },
      { title: 'Add new task', sub: 'Quick action', run: () => openTaskModal() },
      { title: 'Add work routine block', sub: 'Quick action', run: () => openRoutineModal() },
      { title: 'Add daily health habit', sub: 'Quick action', run: () => openHealthModal() },
      { title: 'Add long-term goal', sub: 'Quick action', run: () => openGoalModal() },
      { title: 'Add reminder', sub: 'Quick action', run: () => openReminderModal() },
      { title: 'Toggle light / dark theme', sub: 'Appearance', run: () => toggleTheme() },
      { title: 'Export JSON backup', sub: 'Data', run: () => exportBackup() }
    ].filter(a => !q || a.title.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q));

    if (quickActions.length) groups.push({ label: 'Actions', items: quickActions });

    if (q) {
      const searchMatch = (list, label, subFn, onPick) => {
        const matched = list.filter(item =>
          (item.title || '').toLowerCase().includes(q) ||
          (item.notes || '').toLowerCase().includes(q) ||
          (item.category || '').toLowerCase().includes(q) ||
          (item.description || '').toLowerCase().includes(q)
        ).slice(0, 5);
        if (matched.length) {
          groups.push({ label, items: matched.map(m => ({ title: m.title, sub: subFn(m), run: () => onPick(m) })) });
        }
      };
      searchMatch(state.tasks, 'Tasks', t => t.done ? 'Done' : t.priority, t => { ui.view = 'tasks'; render(); openTaskModal(t); });
      searchMatch(state.routine, 'Work Routine', r => r.time, r => { ui.view = 'routine'; render(); openRoutineModal(r); });
      searchMatch(state.health, 'Health Checklist', h => h.target || h.category, h => { ui.view = 'health'; render(); openHealthModal(h); });
      searchMatch(state.goals, 'Long-Term Goals', g => `${g.progress}%`, g => { ui.view = 'goals'; render(); openGoalModal(g); });
      searchMatch(state.reminders, 'Reminders', r => formatRelativeDateTime(r.dueAt), r => { ui.view = 'reminders'; render(); openReminderModal(r); });
      const calMatches = (state.google?.events || []).filter(ev =>
        (ev.title || '').toLowerCase().includes(q) ||
        (ev.location || '').toLowerCase().includes(q) ||
        (ev.calendarName || '').toLowerCase().includes(q)
      ).slice(0, 5);
      if (calMatches.length) {
        groups.push({
          label: 'Google Calendar',
          items: calMatches.map(ev => ({
            title: ev.title,
            sub: formatShortDate(toLocalDateStr(new Date(ev.start))),
            run: () => { ui.view = 'routine'; ui.routineFilter = 'Calendar'; render(); }
          }))
        });
      }
    } else {
      groups.push({
        label: 'Navigate',
        items: VIEW_ORDER.map((v, i) => ({
          title: `Go to ${v === 'routine' ? 'Work Routine' : v[0].toUpperCase() + v.slice(1)}`,
          sub: `Key ${i + 1}`,
          run: () => { ui.view = v; render(); }
        }))
      });
    }

    const flat = [];
    let html = '';
    groups.forEach(g => {
      html += `<div class="cmd-group-label">${escapeHtml(g.label)}</div>`;
      g.items.forEach(item => {
        const idx = flat.length;
        flat.push(item);
        html += `
          <button class="cmd-item ${idx === ui.cmdIndex ? 'selected' : ''}" data-cmd-idx="${idx}" type="button">
            <span>${escapeHtml(item.title)}</span>
            <span class="cmd-item-sub">${escapeHtml(item.sub)}</span>
          </button>
        `;
      });
    });

    ui.cmdActions = flat;
    cmdResults.innerHTML = flat.length ? html : `<div class="empty-state">No matches for "${escapeHtml(query)}"</div>`;
  }

  // ------------------------------------------------------------------------
  // Theme, Export, Import, Reset
  // ------------------------------------------------------------------------
  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    saveState();
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dashboard-2027-backup-${toLocalDateStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup exported');
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks)) {
          showToast('Invalid backup file format.');
          return;
        }
        state = { ...createDefaultState(), ...parsed };
        applyTheme();
        saveState();
        render();
        showToast('Backup imported successfully');
      } catch {
        showToast('Could not read JSON backup file.');
      }
    };
    reader.readAsText(file);
  }

  // ------------------------------------------------------------------------
  // Global Event Listeners (Delegated)
  // ------------------------------------------------------------------------
  document.addEventListener('click', e => {
    // Close dropdown menu when clicking outside
    const dataMenu = document.getElementById('data-menu');
    const dataMenuBtn = document.getElementById('btn-data-menu');
    if (dataMenu && !dataMenu.classList.contains('hidden')) {
      if (!dataMenu.contains(e.target) && !dataMenuBtn.contains(e.target)) {
        dataMenu.classList.add('hidden');
        dataMenuBtn.setAttribute('aria-expanded', 'false');
      }
    }

    // Navigation buttons
    const navBtn = e.target.closest('[data-nav], .tab-btn');
    if (navBtn) {
      const targetView = navBtn.dataset.nav || navBtn.dataset.view;
      if (targetView && VIEW_ORDER.includes(targetView)) {
        ui.view = targetView;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    // Command item click
    const cmdItem = e.target.closest('[data-cmd-idx]');
    if (cmdItem) {
      const idx = Number(cmdItem.dataset.cmdIdx);
      const act = ui.cmdActions[idx];
      if (act) {
        closeCmdPalette();
        act.run();
      }
      return;
    }

    // Data actions
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const id = el.dataset.id;

    switch (action) {
      case 'close-modal':
        closeModal();
        break;
      case 'open-google-sync':
        openGoogleSyncModal();
        break;
      case 'sync-google-now':
        syncWithGoogle(true);
        break;
      case 'open-ics-import':
        document.getElementById('ics-file-input').click();
        break;
      case 'open-add-routine':
        openRoutineModal();
        break;
      case 'open-add-task':
        openTaskModal();
        break;
      case 'open-add-health':
        openHealthModal();
        break;
      case 'open-add-goal':
        openGoalModal();
        break;
      case 'open-add-reminder':
        openReminderModal();
        break;
      case 'edit-routine': {
        const item = state.routine.find(r => r.id === id);
        if (item) openRoutineModal(item);
        break;
      }
      case 'edit-task': {
        const item = state.tasks.find(t => t.id === id);
        if (item) openTaskModal(item);
        break;
      }
      case 'edit-health': {
        const item = state.health.find(h => h.id === id);
        if (item) openHealthModal(item);
        break;
      }
      case 'edit-goal': {
        const item = state.goals.find(g => g.id === id);
        if (item) openGoalModal(item);
        break;
      }
      case 'edit-reminder': {
        const item = state.reminders.find(r => r.id === id);
        if (item) openReminderModal(item);
        break;
      }
      case 'delete-routine':
        deleteItem('routine', id, 'Routine block removed');
        break;
      case 'delete-task':
        deleteItem('tasks', id, 'Task deleted');
        break;
      case 'delete-health':
        deleteItem('health', id, 'Health habit removed');
        break;
      case 'delete-goal':
        deleteItem('goals', id, 'Goal deleted');
        break;
      case 'delete-reminder':
        deleteItem('reminders', id, 'Reminder deleted');
        break;
      case 'toggle-routine': {
        const item = state.routine.find(r => r.id === id);
        if (item) {
          item.done = !item.done;
          saveState();
          render();
        }
        break;
      }
      case 'toggle-task': {
        const item = state.tasks.find(t => t.id === id);
        if (item) {
          item.done = !item.done;
          item.status = item.done ? 'done' : 'todo';
          saveState();
          render();
          if (item.source === 'google' && state.google?.twoWayTasks) {
            pushGoogleTaskToggle(item);
          }
        }
        break;
      }
      case 'move-task': {
        const item = state.tasks.find(t => t.id === id);
        const status = el.dataset.status;
        if (item && status) {
          const prevDone = item.done;
          item.status = status;
          item.done = status === 'done';
          saveState();
          render();
          if (item.source === 'google' && state.google?.twoWayTasks && prevDone !== item.done) {
            pushGoogleTaskToggle(item);
          }
        }
        break;
      }
      case 'toggle-health': {
        const item = state.health.find(h => h.id === id);
        if (item) {
          item.done = !item.done;
          saveState();
          render();
        }
        break;
      }
      case 'set-water': {
        state.water = Math.max(0, Math.min(state.waterGoal || 8, Number(el.dataset.value)));
        saveState();
        render();
        break;
      }
      case 'set-mood': {
        const v = Number(el.dataset.value);
        state.mood = state.mood === v ? null : v;
        saveState();
        render();
        break;
      }
      case 'toggle-milestone': {
        const g = state.goals.find(x => x.id === el.dataset.goalId);
        const ms = g?.milestones?.find(m => m.id === el.dataset.msId);
        if (g && ms) {
          ms.done = !ms.done;
          g.progress = Math.round((g.milestones.filter(m => m.done).length / g.milestones.length) * 100);
          saveState();
          render();
        }
        break;
      }
      case 'bump-goal': {
        const g = state.goals.find(x => x.id === id);
        if (g) {
          g.progress = Math.max(0, Math.min(100, (Number(g.progress) || 0) + Number(el.dataset.delta || 10)));
          saveState();
          render();
        }
        break;
      }
      case 'toggle-reminder': {
        const r = state.reminders.find(x => x.id === id);
        if (r) {
          if (!r.done && r.repeat && r.repeat !== 'none') {
            r.dueAt = advanceRecurringDateTime(r.dueAt, r.repeat);
            state.notifiedIds = state.notifiedIds.filter(nid => nid !== r.id);
            showToast(`Recurring reminder moved to ${formatShortDate(r.dueAt.split('T')[0])}`);
          } else {
            r.done = !r.done;
          }
          saveState();
          render();
        }
        break;
      }
      case 'snooze-reminder': {
        const r = state.reminders.find(x => x.id === id);
        if (r) {
          const base = parseLocalDateTime(r.dueAt) || new Date();
          const ref = base < new Date() ? new Date() : base;
          const next = new Date(ref.getTime() + 60 * 60 * 1000);
          r.dueAt = toLocalDateTimeStr(next);
          state.notifiedIds = state.notifiedIds.filter(nid => nid !== r.id);
          saveState();
          render();
          showToast('Snoozed for 1 hour');
        }
        break;
      }
      case 'filter-routine':
        ui.routineFilter = el.dataset.value;
        render();
        break;
      case 'filter-task':
        ui.taskFilter = el.dataset.value;
        render();
        break;
      case 'filter-task-prio':
        ui.taskPriority = el.dataset.value;
        render();
        break;
      case 'toggle-task-layout':
        ui.taskLayout = ui.taskLayout === 'list' ? 'board' : 'list';
        render();
        break;
      case 'filter-goal':
        ui.goalFilter = el.dataset.value;
        render();
        break;
      case 'filter-reminder':
        ui.reminderFilter = el.dataset.value;
        render();
        break;
      case 'start-focus-item':
        pauseTimer();
        timer.label = el.dataset.title || 'Focus Session';
        timer.duration = (Number(el.dataset.minutes) || 25) * 60;
        timer.secondsLeft = timer.duration;
        ui.view = 'routine';
        startTimer();
        break;
      case 'set-timer-preset':
        resetTimer(Number(el.dataset.minutes) || 25);
        break;
      case 'toggle-timer':
        if (timer.running) {
          pauseTimer();
          render();
        } else {
          startTimer();
        }
        break;
      case 'reset-timer':
        resetTimer();
        break;
    }
  });

  // Quick Task Form Submission
  document.addEventListener('submit', e => {
    const form = e.target.closest('form[data-form="quick-task"]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim();
    const priority = String(fd.get('priority') || 'medium');
    if (!title) return;
    state.tasks.unshift({
      id: uid('tk'),
      title,
      priority,
      status: 'todo',
      dueDate: ui.taskFilter === 'upcoming' ? addDays(toLocalDateStr(), 1) : toLocalDateStr(),
      category: 'Work',
      notes: '',
      subtasks: [],
      done: false
    });
    saveState();
    render();
    showToast('Task added');
  });

  // ------------------------------------------------------------------------
  // Google Calendar & Tasks Integration (Apps Script Bridge + ICS Import)
  // ------------------------------------------------------------------------
  function setupAutoSyncTimer() {
    if (googleAutoSyncTimer) {
      clearInterval(googleAutoSyncTimer);
      googleAutoSyncTimer = null;
    }
    const mins = Number(state.google?.autoSyncMinutes) || 0;
    if (state.google?.scriptUrl && mins > 0) {
      googleAutoSyncTimer = setInterval(() => syncWithGoogle(false), mins * 60 * 1000);
    }
  }

  function mergeGoogleTasks(remoteTasks) {
    const incomingIds = new Set(remoteTasks.map(t => t.googleTaskId));
    const localByGoogleId = new Map();
    state.tasks.forEach(t => {
      if (t.source === 'google' && t.googleTaskId) localByGoogleId.set(t.googleTaskId, t);
    });

    // Keep all local tasks + any Google tasks still present remotely
    state.tasks = state.tasks.filter(t => t.source !== 'google' || incomingIds.has(t.googleTaskId));

    remoteTasks.forEach(rt => {
      const existing = localByGoogleId.get(rt.googleTaskId);
      if (existing) {
        existing.title = rt.title;
        existing.notes = rt.notes || '';
        existing.dueDate = rt.dueDate || '';
        existing.googleListId = rt.googleListId || '';
        existing.googleListTitle = rt.googleListTitle || '';
        existing.done = Boolean(rt.done);
        existing.status = existing.done ? 'done' : (existing.status === 'in_progress' ? 'in_progress' : 'todo');
      } else {
        state.tasks.push({
          id: uid('gt'),
          source: 'google',
          googleTaskId: rt.googleTaskId,
          googleListId: rt.googleListId || '@default',
          googleListTitle: rt.googleListTitle || 'Tasks',
          title: rt.title,
          priority: 'medium',
          status: rt.done ? 'done' : 'todo',
          dueDate: rt.dueDate || '',
          category: 'Google',
          notes: rt.notes || '',
          subtasks: [],
          done: Boolean(rt.done)
        });
      }
    });
  }

  async function syncWithGoogle(manual = true) {
    const g = state.google;
    if (!g || !g.scriptUrl) {
      if (manual) openGoogleSyncModal();
      return;
    }
    if (ui.googleSyncing) return;

    ui.googleSyncing = true;
    g.lastError = '';
    updateGoogleSyncPill();

    try {
      const url = new URL(g.scriptUrl);
      url.searchParams.set('days', String(g.calendarDays || 7));
      if (g.token) url.searchParams.set('token', g.token);
      if (g.calendarFilter) url.searchParams.set('calendars', g.calendarFilter);
      url.searchParams.set('_t', String(Date.now()));

      const res = await fetch(url.toString(), { method: 'GET', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status} from Google Apps Script`);
      const data = await res.json();
      if (!data || !data.ok) throw new Error(data?.error || 'Invalid response from script.');

      g.events = Array.isArray(data.events) ? data.events : [];
      g.taskLists = Array.isArray(data.taskLists) ? data.taskLists : [];
      g.tasksWarning = data.tasksWarning || '';
      g.lastSyncedAt = data.syncedAt || new Date().toISOString();
      g.lastError = '';

      if (Array.isArray(data.tasks)) {
        mergeGoogleTasks(data.tasks);
      }

      saveState();
      if (manual) {
        const msg = `Synced ${g.events.length} event${g.events.length === 1 ? '' : 's'} & ${(data.tasks || []).length} task${(data.tasks || []).length === 1 ? '' : 's'}`;
        showToast(msg);
      }
    } catch (err) {
      g.lastError = err && err.message ? err.message : String(err);
      saveState();
      if (manual) showToast(`Google sync failed: ${g.lastError}`);
    } finally {
      ui.googleSyncing = false;
      render();
      if (!modalBackdrop.classList.contains('hidden') && modalTitle.textContent === 'Google Calendar & Tasks Sync') {
        openGoogleSyncModal();
      }
    }
  }

  async function pushGoogleTaskToggle(task) {
    const g = state.google;
    if (!g?.scriptUrl || !task.googleTaskId) return;
    try {
      // text/plain avoids CORS preflight OPTIONS on Google Apps Script
      const res = await fetch(g.scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'toggleTask',
          token: g.token || '',
          listId: task.googleListId || '@default',
          taskId: task.googleTaskId,
          done: task.done
        })
      });
      const data = await res.json();
      if (!data || !data.ok) {
        showToast(`Local update saved; Google sync failed: ${data?.error || 'error'}`);
      } else {
        showToast(task.done ? 'Completed in Google Tasks' : 'Reopened in Google Tasks');
      }
    } catch {
      showToast('Saved locally (could not reach Google Tasks)');
    }
  }

  function parseIcsDate(val) {
    if (!val) return { date: null, allDay: false };
    const clean = val.trim();
    // All-day YYYYMMDD
    if (/^\d{8}$/.test(clean)) {
      const y = Number(clean.slice(0, 4));
      const m = Number(clean.slice(4, 6)) - 1;
      const d = Number(clean.slice(6, 8));
      return { date: new Date(y, m, d), allDay: true };
    }
    // Date-time YYYYMMDDTHHMMSS(Z)
    const match = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
    if (match) {
      const [, y, m, d, hh, mm, ss, z] = match;
      const dt = z
        ? new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)))
        : new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));
      return { date: dt, allDay: false };
    }
    return { date: null, allDay: false };
  }

  function parseIcsEvents(text) {
    // Unfold RFC 5545 folded lines
    const unfolded = text.replace(/\r?\n[ \t]/g, '');
    const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
    const events = [];
    const now = new Date();
    const minTime = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
    const maxTime = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 31).getTime();

    blocks.forEach(block => {
      const body = block.split(/END:VEVENT/i)[0] || '';
      const getProp = name => {
        const re = new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, 'im');
        const m = body.match(re);
        return m ? m[1].trim().replace(/\\n/g, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';') : '';
      };
      const title = getProp('SUMMARY');
      const rawStart = getProp('DTSTART');
      const rawEnd = getProp('DTEND');
      const uidVal = getProp('UID') || uid('ics');
      const location = getProp('LOCATION');
      const notes = getProp('DESCRIPTION');

      const s = parseIcsDate(rawStart);
      if (!title || !s.date) return;
      const e = parseIcsDate(rawEnd);
      const endDate = e.date || (s.allDay ? new Date(s.date.getTime() + 86400000) : new Date(s.date.getTime() + 3600000));

      if (endDate.getTime() < minTime || s.date.getTime() > maxTime) return;
      events.push({
        id: `${uidVal}_${s.date.getTime()}`,
        title,
        start: s.date.toISOString(),
        end: endDate.toISOString(),
        allDay: s.allDay,
        location,
        notes,
        calendarName: 'ICS Import',
        color: ''
      });
    });

    return events.sort((a, b) => a.start.localeCompare(b.start));
  }

  function openGoogleSyncModal() {
    const g = state.google;
    const isConnected = Boolean(g.scriptUrl);
    const statusClass = g.lastError ? 'error' : g.tasksWarning ? 'warn' : g.lastSyncedAt ? 'ok' : '';
    const gTaskCount = state.tasks.filter(t => t.source === 'google').length;

    let statusHtml = '';
    if (g.lastError) {
      statusHtml = `<div class="sync-status-box error"><div><strong>Sync error</strong><div style="margin-top:2px;">${escapeHtml(g.lastError)}</div></div></div>`;
    } else if (g.tasksWarning) {
      statusHtml = `<div class="sync-status-box warn"><div><strong>Partial sync</strong><div style="margin-top:2px;">${escapeHtml(g.tasksWarning)}</div></div></div>`;
    } else if (g.lastSyncedAt || g.events.length) {
      statusHtml = `
        <div class="sync-status-box ok">
          <div>
            <strong>${isConnected ? 'Connected' : 'Calendar imported'}</strong>
            <div class="muted" style="margin-top:2px;">${g.events.length} upcoming event${g.events.length === 1 ? '' : 's'} · ${gTaskCount} Google task${gTaskCount === 1 ? '' : 's'}${g.lastSyncedAt ? ` · Last synced ${escapeHtml(formatRelativePast(g.lastSyncedAt))}` : ''}</div>
          </div>
          ${isConnected ? `<button class="btn btn-secondary btn-sm" data-action="sync-google-now" type="button">${ui.googleSyncing ? 'Syncing...' : 'Sync now'}</button>` : ''}
        </div>
      `;
    } else {
      statusHtml = `
        <div class="sync-status-box">
          <div>
            <strong>Not connected yet</strong>
            <div class="muted" style="margin-top:2px;">Paste your private Google Apps Script URL below (instructions in <code>google-apps-script/SETUP.md</code>), or import a Google Calendar <code>.ics</code> file.</div>
          </div>
        </div>
      `;
    }

    openModal('Google Calendar & Tasks Sync', `
      ${statusHtml}
      <form class="form-stack" id="google-sync-form">
        <div class="field">
          <label for="g-url">Google Apps Script Web App URL</label>
          <input id="g-url" name="scriptUrl" type="url" value="${escapeHtml(g.scriptUrl || '')}" placeholder="https://script.google.com/macros/s/.../exec" />
        </div>
        <div class="form-row">
          <div class="field">
            <label for="g-token">Secret token (optional)</label>
            <input id="g-token" name="token" type="password" value="${escapeHtml(g.token || '')}" placeholder="Matches SECRET_TOKEN in Code.gs" />
          </div>
          <div class="field">
            <label for="g-auto">Auto-sync interval</label>
            <select id="g-auto" name="autoSyncMinutes">
              ${[[0, 'Manual only'], [5, 'Every 5 min'], [15, 'Every 15 min'], [30, 'Every 30 min'], [60, 'Every hour']].map(([v, l]) => `<option value="${v}" ${Number(g.autoSyncMinutes) === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="g-days">Calendar lookahead (days)</label>
            <input id="g-days" name="calendarDays" type="number" min="1" max="31" value="${Number(g.calendarDays) || 7}" />
          </div>
          <div class="field">
            <label for="g-cals">Calendars filter (optional)</label>
            <input id="g-cals" name="calendarFilter" type="text" value="${escapeHtml(g.calendarFilter || '')}" placeholder="Blank = all selected" />
          </div>
        </div>
        <label class="checkbox-row">
          <input type="checkbox" name="twoWayTasks" ${g.twoWayTasks !== false ? 'checked' : ''} />
          <span>Sync task check-offs back to Google Tasks</span>
        </label>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:4px;">
          <button class="btn btn-ghost" style="font-size:12px;" data-action="open-ics-import" type="button">Import .ics calendar file</button>
          ${g.events.length || gTaskCount ? `<button class="btn btn-ghost" style="font-size:12px;color:var(--danger);" id="btn-clear-google" type="button">Disconnect & clear synced</button>` : ''}
        </div>
        <div class="form-footer">
          <button class="btn btn-secondary" type="button" data-action="close-modal">Close</button>
          <button class="btn btn-primary" type="submit">Save & Sync Now</button>
        </div>
      </form>
    `);

    modalBody.querySelector('#google-sync-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const rawUrl = String(fd.get('scriptUrl') || '').trim();
      if (rawUrl && !isSafeUrl(rawUrl)) {
        showToast('Please enter a valid https:// Apps Script URL.');
        return;
      }
      g.scriptUrl = rawUrl;
      g.token = String(fd.get('token') || '').trim();
      g.autoSyncMinutes = Number(fd.get('autoSyncMinutes')) || 0;
      g.calendarDays = Math.min(31, Math.max(1, Number(fd.get('calendarDays')) || 7));
      g.calendarFilter = String(fd.get('calendarFilter') || '').trim();
      g.twoWayTasks = fd.get('twoWayTasks') === 'on';
      g.lastError = '';
      saveState();
      setupAutoSyncTimer();
      if (g.scriptUrl) {
        syncWithGoogle(true);
      } else {
        updateGoogleSyncPill();
        closeModal();
        showToast('Google sync settings saved');
      }
    });

    const clearBtn = modalBody.querySelector('#btn-clear-google');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        state.google = { ...createDefaultState().google };
        state.tasks = state.tasks.filter(t => t.source !== 'google');
        setupAutoSyncTimer();
        saveState();
        closeModal();
        render();
        showToast('Google sync disconnected');
      });
    }
  }

  // Static Header & Modal Controls
  document.getElementById('btn-home').addEventListener('click', () => { ui.view = 'overview'; render(); });
  document.getElementById('btn-quick-add').addEventListener('click', openQuickAddPicker);
  document.getElementById('btn-google-sync').addEventListener('click', openGoogleSyncModal);
  document.getElementById('btn-theme').addEventListener('click', toggleTheme);
  document.getElementById('btn-search').addEventListener('click', openCmdPalette);
  document.getElementById('btn-focus-pill').addEventListener('click', () => { ui.view = 'routine'; render(); });
  document.getElementById('modal-close').addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', e => { if (e.target === modalBackdrop) closeModal(); });
  cmdBackdrop.addEventListener('click', e => { if (e.target === cmdBackdrop) closeCmdPalette(); });

  document.getElementById('ics-file-input').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const events = parseIcsEvents(String(reader.result || ''));
        state.google.events = events;
        state.google.lastSyncedAt = new Date().toISOString();
        state.google.lastError = '';
        saveState();
        closeModal();
        render();
        showToast(`Imported ${events.length} calendar event${events.length === 1 ? '' : 's'}`);
      } catch {
        showToast('Could not parse .ics calendar file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  // Daily Intention Input
  document.getElementById('daily-intention').addEventListener('input', e => {
    state.intention = e.target.value;
    saveState();
  });

  // Data Dropdown Menu
  const dataMenuBtn = document.getElementById('btn-data-menu');
  const dataMenu = document.getElementById('data-menu');
  dataMenuBtn.addEventListener('click', () => {
    const isHidden = dataMenu.classList.toggle('hidden');
    dataMenuBtn.setAttribute('aria-expanded', String(!isHidden));
  });

  document.getElementById('menu-export').addEventListener('click', () => {
    dataMenu.classList.add('hidden');
    exportBackup();
  });

  document.getElementById('menu-import').addEventListener('click', () => {
    dataMenu.classList.add('hidden');
    document.getElementById('import-file-input').click();
  });

  document.getElementById('import-file-input').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (file) importBackup(file);
    e.target.value = '';
  });

  document.getElementById('menu-notify').addEventListener('click', async () => {
    dataMenu.classList.add('hidden');
    if (!('Notification' in window)) {
      showToast('Browser notifications are not supported here.');
      return;
    }
    if (state.notificationsEnabled && Notification.permission === 'granted') {
      state.notificationsEnabled = false;
      saveState();
      updateNavBadges();
      showToast('Reminder alerts disabled');
      return;
    }
    const perm = await Notification.requestPermission();
    state.notificationsEnabled = perm === 'granted';
    saveState();
    updateNavBadges();
    showToast(perm === 'granted' ? 'Reminder alerts enabled' : 'Notification permission denied');
  });

  document.getElementById('menu-reset-today').addEventListener('click', () => {
    dataMenu.classList.add('hidden');
    const snapshot = JSON.stringify({
      routine: state.routine.map(r => r.done),
      health: state.health.map(h => h.done),
      water: state.water,
      mood: state.mood
    });
    state.routine.forEach(r => { r.done = false; });
    state.health.forEach(h => { h.done = false; });
    state.water = 0;
    state.mood = null;
    saveState();
    render();
    showToast('Today’s checklists reset', () => {
      const snap = JSON.parse(snapshot);
      state.routine.forEach((r, i) => { r.done = Boolean(snap.routine[i]); });
      state.health.forEach((h, i) => { h.done = Boolean(snap.health[i]); });
      state.water = snap.water;
      state.mood = snap.mood;
    });
  });

  document.getElementById('menu-reset-all').addEventListener('click', () => {
    dataMenu.classList.add('hidden');
    openModal('Restore starter data?', `
      <div class="form-stack">
        <p style="margin:0;color:var(--text-secondary);">This replaces all current routine blocks, tasks, health habits, goals, and reminders with the default sample dashboard. Consider exporting a backup first.</p>
        <div class="form-footer">
          <button class="btn btn-secondary" type="button" data-action="close-modal">Cancel</button>
          <button class="btn btn-danger" type="button" id="confirm-reset-all">Restore defaults</button>
        </div>
      </div>
    `);
    modalBody.querySelector('#confirm-reset-all').addEventListener('click', () => {
      const prevTheme = state.theme;
      state = createDefaultState();
      state.theme = prevTheme;
      saveState();
      closeModal();
      render();
      showToast('Starter data restored');
    });
  });

  // Command Palette Input & Keyboard Nav
  cmdInput.addEventListener('input', e => {
    ui.cmdIndex = 0;
    renderCmdResults(e.target.value);
  });

  cmdInput.addEventListener('keydown', e => {
    if (!ui.cmdActions.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      ui.cmdIndex = (ui.cmdIndex + 1) % ui.cmdActions.length;
      renderCmdResults(cmdInput.value);
      cmdResults.querySelector('.cmd-item.selected')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      ui.cmdIndex = (ui.cmdIndex - 1 + ui.cmdActions.length) % ui.cmdActions.length;
      renderCmdResults(cmdInput.value);
      cmdResults.querySelector('.cmd-item.selected')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const act = ui.cmdActions[ui.cmdIndex];
      if (act) {
        closeCmdPalette();
        act.run();
      }
    }
  });

  // Global Keyboard Shortcuts
  document.addEventListener('keydown', e => {
    const isMod = e.ctrlKey || e.metaKey;
    if (isMod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (cmdBackdrop.classList.contains('hidden')) openCmdPalette();
      else closeCmdPalette();
      return;
    }

    if (e.key === 'Escape') {
      if (!cmdBackdrop.classList.contains('hidden')) closeCmdPalette();
      else if (!modalBackdrop.classList.contains('hidden')) closeModal();
      dataMenu.classList.add('hidden');
      return;
    }

    // Ignore single-key shortcuts while typing
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || !modalBackdrop.classList.contains('hidden') || !cmdBackdrop.classList.contains('hidden')) {
      return;
    }

    if (e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openQuickAddPicker();
    } else if (/^[1-6]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      if (VIEW_ORDER[idx]) {
        ui.view = VIEW_ORDER[idx];
        render();
      }
    }
  });

  // ------------------------------------------------------------------------
  // Initialize
  // ------------------------------------------------------------------------
  applyTheme();
  updateClockAndGreeting();
  render();
  setInterval(updateClockAndGreeting, 1000);
  setupAutoSyncTimer();
  if (state.google?.scriptUrl) {
    syncWithGoogle(false);
  }
})();
