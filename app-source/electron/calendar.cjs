/**
 * Apple Calendar bridge (macOS).
 * Runs a small JavaScript-for-Automation script with EventKit through `osascript`,
 * so it reads every account already in Calendar.app (iCloud, Google, Exchange)
 * and expands repeating events. Tempo only ever writes to its own "Tempo" calendar.
 *
 * Requests: { op: 'status' | 'request' | 'list' | 'upsert' | 'remove' | 'move', ... }
 * 'move' is the only write outside the Tempo calendar: it moves one event the user dragged in Tempo.
 */
const { execFile } = require('child_process');

const SCRIPT = String.raw`
ObjC.import('Foundation');
ObjC.import('EventKit');
ObjC.import('AppKit');

function str(x) { try { if (!x || (x.isNil && x.isNil())) return ''; return ObjC.unwrap(x) || ''; } catch (e) { return ''; } }
function hex(cal) {
  try {
    var c = cal.color.colorUsingColorSpace($.NSColorSpace.sRGBColorSpace);
    var h = function (v) { var s = Math.round(v * 255).toString(16); return s.length < 2 ? '0' + s : s; };
    return '#' + h(c.redComponent) + h(c.greenComponent) + h(c.blueComponent);
  } catch (e) { return '#8E8E93'; }
}
function nsDate(ms) { return $.NSDate.dateWithTimeIntervalSince1970(ms / 1000); }
function status() { return Number($.EKEventStore.authorizationStatusForEntityType(0)); }
// 0 not asked, 1 restricted, 2 denied, 3 full access, 4 write only

function requestAccess(store) {
  var done = false, ok = false, err = '';
  var cb = function (granted, error) { ok = !!granted; if (error && !error.isNil()) err = str(error.localizedDescription); done = true; };
  if (store.respondsToSelector('requestFullAccessToEventsWithCompletion:')) store.requestFullAccessToEventsWithCompletion(cb);
  else store.requestAccessToEntityTypeCompletion(0, cb);
  var until = Date.now() + 120000;
  while (!done && Date.now() < until) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.2));
  return { granted: ok, error: err, status: status() };
}

function tempoCalendar(store, create) {
  var cals = store.calendarsForEntityType(0);
  for (var i = 0; i < cals.count; i++) { var c = cals.objectAtIndex(i); if (str(c.title) === 'Tempo' && c.allowsContentModifications) return c; }
  if (!create) return null;
  var cal = $.EKCalendar.calendarForEntityTypeEventStore(0, store);
  cal.title = 'Tempo';
  try { cal.color = $.NSColor.colorWithSRGBRedGreenBlueAlpha(0.94, 0.27, 0.27, 1); } catch (e) {}
  var src = null;
  try { var d = store.defaultCalendarForNewEvents; if (d && !d.isNil()) src = d.source; } catch (e) {}
  if (!src) {
    var sources = store.sources;
    for (var j = 0; j < sources.count; j++) { var s = sources.objectAtIndex(j); if (Number(s.sourceType) === 0 || Number(s.sourceType) === 2) { src = s; break; } }
  }
  if (!src) throw new Error('No calendar account found to hold the Tempo calendar.');
  cal.source = src;
  if (!store.saveCalendarCommitError(cal, true, null)) throw new Error('Could not create the Tempo calendar.');
  return cal;
}

function run(argv) {
  try {
    var req = JSON.parse(argv[0] || '{}');
    if (req.op === 'status') return JSON.stringify({ status: status() });
    var store = $.EKEventStore.alloc.init;
    if (req.op === 'request' || status() === 0) {
      var r = requestAccess(store);
      if (req.op === 'request') return JSON.stringify(r);
    }
    var st = status();
    if (st !== 3) return JSON.stringify({ error: 'no-access', status: st });
    store = $.EKEventStore.alloc.init;

    if (req.op === 'list') {
      var cals = store.calendarsForEntityType(0);
      var pred = store.predicateForEventsWithStartDateEndDateCalendars(nsDate(req.from), nsDate(req.to), cals);
      var evs = store.eventsMatchingPredicate(pred);
      var out = [];
      for (var i = 0; i < evs.count; i++) {
        var e = evs.objectAtIndex(i);
        var cal = e.calendar;
        out.push({
          id: str(e.eventIdentifier),
          title: str(e.title),
          start: Number(e.startDate.timeIntervalSince1970) * 1000,
          end: Number(e.endDate.timeIntervalSince1970) * 1000,
          allDay: !!e.isAllDay,
          calendar: str(cal.title),
          calendarId: str(cal.calendarIdentifier),
          color: hex(cal),
          location: str(e.location),
          notes: str(e.notes).slice(0, 500),
          recurring: !!e.hasRecurrenceRules,
          tempo: str(cal.title) === 'Tempo',
        });
      }
      return JSON.stringify({ events: out });
    }

    if (req.op === 'upsert') {
      var tc = tempoCalendar(store, true);
      var res = [];
      (req.items || []).forEach(function (it) {
        try {
          var ev = it.eventId ? store.eventWithIdentifier(it.eventId) : null;
          if (!ev || ev.isNil()) ev = $.EKEvent.eventWithEventStore(store);
          ev.calendar = tc;
          ev.title = it.title;
          ev.allDay = !!it.allDay;
          ev.startDate = nsDate(it.start);
          ev.endDate = nsDate(it.end);
          ev.notes = it.notes || '';
          var ok = store.saveEventSpanCommitError(ev, 0, false, null);
          res.push({ taskId: it.taskId, eventId: ok ? str(ev.eventIdentifier) : '', ok: !!ok });
        } catch (e) { res.push({ taskId: it.taskId, eventId: '', ok: false, error: String(e) }); }
      });
      store.commit(null);
      return JSON.stringify({ results: res });
    }

    if (req.op === 'move') {
      // Move ONE occurrence of an event in any of the user's calendars (dragged in Tempo's day view).
      // Repeating events: find the occurrence that starts at oldStart and change only that one (span 0 = this event).
      var allCals = store.calendarsForEntityType(0);
      var p2 = store.predicateForEventsWithStartDateEndDateCalendars(nsDate(req.oldStart - 60000), nsDate(req.oldStart + 60000), allCals);
      var found = store.eventsMatchingPredicate(p2);
      var target = null;
      for (var k = 0; k < found.count; k++) {
        var f = found.objectAtIndex(k);
        if (str(f.eventIdentifier) === req.eventId && Math.abs(Number(f.startDate.timeIntervalSince1970) * 1000 - req.oldStart) < 60000) { target = f; break; }
      }
      if (!target) return JSON.stringify({ error: 'Event not found. It may have changed in Calendar.' });
      if (!target.calendar.allowsContentModifications) return JSON.stringify({ error: 'This calendar is read-only.' });
      target.startDate = nsDate(req.start);
      target.endDate = nsDate(req.end);
      var okMove = store.saveEventSpanCommitError(target, 0, true, null);
      return JSON.stringify(okMove ? { ok: true } : { error: 'Calendar did not save the change.' });
    }

    if (req.op === 'remove') {
      var n = 0;
      (req.eventIds || []).forEach(function (id) {
        var ev = store.eventWithIdentifier(id);
        if (ev && !ev.isNil() && str(ev.calendar.title) === 'Tempo') { if (store.removeEventSpanCommitError(ev, 0, false, null)) n++; }
      });
      store.commit(null);
      return JSON.stringify({ removed: n });
    }
    return JSON.stringify({ error: 'unknown op' });
  } catch (e) {
    return JSON.stringify({ error: String(e && e.message || e) });
  }
}
`;

function runCalendar(req) {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin') return resolve({ error: 'mac-only' });
    execFile('osascript', ['-l', 'JavaScript', '-e', SCRIPT, JSON.stringify(req || {})], { timeout: 150000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return resolve({ error: String((stderr || err.message || err)).trim().slice(0, 400) });
      try {
        resolve(JSON.parse(String(stdout).trim() || '{}'));
      } catch (e) {
        resolve({ error: 'Unreadable answer from Calendar: ' + String(stdout).slice(0, 200) });
      }
    });
  });
}

module.exports = { runCalendar };
