const DAY = 86400000;
export function chinaDay(time = Date.now()) {
  return new Date(time + 8 * 3600000).toISOString().slice(0, 10);
}
/** Aggregate counts only. A visitor can see shared history, never unrelated activity. */
export function createChatCalendar({ db, all, isFriend }) {
  db.exec('CREATE INDEX IF NOT EXISTS messages_sender_date ON messages(sender_id,created_at)');
  return (owner, viewer, time = Date.now()) => {
    const today = chinaDay(time), end = Date.parse(today + 'T00:00:00Z') + DAY;
    const startDate = new Date(end - 365 * DAY).toISOString().slice(0, 10);
    const scope = owner === viewer ? 'self' : isFriend(owner, viewer) ? 'shared' : 'unavailable';
    if (scope === 'unavailable') return { scope, today, startDate, timezone: 'Asia/Shanghai', days: [] };
    const start = new Date(Date.parse(startDate + 'T00:00:00Z') - 8 * 3600000).toISOString();
    const until = new Date(end - 8 * 3600000).toISOString();
    const author = scope === 'self' ? 'm.sender_id=?' : 'm.sender_id IN (?,?) AND EXISTS(SELECT 1 FROM members shared WHERE shared.conversation_id=m.conversation_id AND shared.user_id=?)';
    const authors = scope === 'self' ? [owner] : [owner, viewer, owner];
    const days = all(`SELECT date(m.created_at,'+8 hours') AS date,COUNT(*) AS count FROM messages m
      JOIN members own ON own.conversation_id=m.conversation_id AND own.user_id=?
      LEFT JOIN conversation_state s ON s.conversation_id=m.conversation_id AND s.user_id=own.user_id
      WHERE EXISTS(SELECT 1 FROM conversations c WHERE c.id=m.conversation_id AND c.type='friend') AND ${author} AND m.created_at>=? AND m.created_at<? AND m.seq>COALESCE(s.cleared_seq,0)
      GROUP BY date(m.created_at,'+8 hours') ORDER BY date`, viewer, ...authors, start, until).map(row => ({date:row.date,count:row.count}));
    return {scope,today,startDate,timezone:'Asia/Shanghai',days};
  };
}
