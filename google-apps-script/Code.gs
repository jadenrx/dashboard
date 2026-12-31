/**
 * Dashboard 2027 — Google Calendar & Google Tasks Bridge (Google Apps Script)
 *
 * Reads your Google Calendar events and Google Tasks and optionally lets the
 * dashboard mark Google Tasks complete or add new tasks back to Google Tasks.
 *
 * Setup: see google-apps-script/SETUP.md (takes ~3 minutes, free, private).
 */

// Optional shared secret token. Leave '' to skip token checking, or set a
// random string and paste the same string into Dashboard 2027 -> Google Sync.
const SECRET_TOKEN = '';

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function isAuthorized(token) {
  if (!SECRET_TOKEN) return true;
  return String(token || '') === SECRET_TOKEN;
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (!isAuthorized(params.token)) {
      return jsonResponse({ ok: false, error: 'Unauthorized: invalid token.' });
    }

    const daysAhead = Math.min(31, Math.max(1, Number(params.days) || 7));
    const calendarFilter = String(params.calendars || '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);

    const events = fetchCalendarEvents(daysAhead, calendarFilter);
    const tasksResult = fetchGoogleTasks();

    return jsonResponse({
      ok: true,
      syncedAt: new Date().toISOString(),
      events: events,
      tasks: tasksResult.tasks,
      taskLists: tasksResult.taskLists,
      tasksWarning: tasksResult.warning || ''
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    if (!isAuthorized(body.token)) {
      return jsonResponse({ ok: false, error: 'Unauthorized: invalid token.' });
    }

    const action = body.action;

    if (action === 'toggleTask') {
      if (typeof Tasks === 'undefined') {
        return jsonResponse({ ok: false, error: 'Tasks API service is not enabled in Apps Script.' });
      }
      const listId = String(body.listId || '@default');
      const taskId = String(body.taskId || '');
      const done = Boolean(body.done);
      if (!taskId) return jsonResponse({ ok: false, error: 'Missing taskId.' });

      const updated = Tasks.Tasks.patch(
        { status: done ? 'completed' : 'needsAction', completed: done ? new Date().toISOString() : null },
        listId,
        taskId
      );
      return jsonResponse({ ok: true, taskId: updated.id, status: updated.status });
    }

    if (action === 'createTask') {
      if (typeof Tasks === 'undefined') {
        return jsonResponse({ ok: false, error: 'Tasks API service is not enabled in Apps Script.' });
      }
      const listId = String(body.listId || '@default');
      const title = String(body.title || '').trim();
      if (!title) return jsonResponse({ ok: false, error: 'Task title is required.' });

      const payload = { title: title };
      if (body.notes) payload.notes = String(body.notes);
      if (body.dueDate) {
        // Google Tasks API expects RFC 3339 date timestamp
        payload.due = String(body.dueDate) + 'T00:00:00.000Z';
      }

      const created = Tasks.Tasks.insert(payload, listId);
      return jsonResponse({
        ok: true,
        task: {
          googleTaskId: created.id,
          googleListId: listId,
          title: created.title || title,
          notes: created.notes || '',
          dueDate: created.due ? String(created.due).slice(0, 10) : '',
          done: created.status === 'completed'
        }
      });
    }

    return jsonResponse({ ok: false, error: 'Unknown action: ' + String(action) });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function fetchCalendarEvents(daysAhead, calendarFilter) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead, 23, 59, 59);

  let calendars = [];
  if (calendarFilter.length > 0) {
    calendars = CalendarApp.getAllCalendars().filter(cal => {
      const name = String(cal.getName() || '').toLowerCase();
      const id = String(cal.getId() || '').toLowerCase();
      return calendarFilter.includes(name) || calendarFilter.includes(id);
    });
  } else {
    calendars = CalendarApp.getAllSelectedCalendars();
  }

  const out = [];
  calendars.forEach(cal => {
    const calName = cal.getName() || 'Calendar';
    const calColor = cal.getColor() || '';
    const events = cal.getEvents(start, end);
    events.forEach(ev => {
      const startTime = ev.getStartTime();
      const endTime = ev.getEndTime();
      const allDay = ev.isAllDayEvent();
      out.push({
        id: ev.getId() + '_' + startTime.getTime(),
        title: ev.getTitle() || '(Untitled event)',
        start: startTime.toISOString(),
        end: endTime.toISOString(),
        allDay: allDay,
        location: ev.getLocation() || '',
        notes: ev.getDescription() || '',
        calendarName: calName,
        color: calColor
      });
    });
  });

  out.sort((a, b) => a.start.localeCompare(b.start));
  return out;
}

function fetchGoogleTasks() {
  if (typeof Tasks === 'undefined') {
    return {
      tasks: [],
      taskLists: [],
      warning: 'Calendar synced, but Google Tasks API is not enabled yet. In Apps Script click Services (+) -> Google Tasks API -> Add, then redeploy.'
    };
  }

  const taskListsResp = Tasks.Tasklists.list({ maxResults: 50 });
  const lists = taskListsResp.items || [];
  const taskLists = [];
  const tasks = [];

  lists.forEach(list => {
    taskLists.push({ id: list.id, title: list.title || 'Tasks' });
    const resp = Tasks.Tasks.list(list.id, {
      showCompleted: true,
      showHidden: false,
      maxResults: 100
    });
    const items = resp.items || [];
    items.forEach(t => {
      if (!t.title) return;
      tasks.push({
        googleTaskId: t.id,
        googleListId: list.id,
        googleListTitle: list.title || 'Tasks',
        title: t.title,
        notes: t.notes || '',
        dueDate: t.due ? String(t.due).slice(0, 10) : '',
        done: t.status === 'completed',
        updated: t.updated || ''
      });
    });
  });

  return { tasks: tasks, taskLists: taskLists, warning: '' };
}
