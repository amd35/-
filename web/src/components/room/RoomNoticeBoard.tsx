/**
 * «إشعار الغرفة» — the rules card under the seats.
 * The «يلا فون دردشة - دخل الغرفة» welcome card was removed on request.
 */
export const DEFAULT_ROOM_RULES = [
  'قوانين الرووم',
  'اتخاذ ممنوع 🚫',
  'شتيمة زايدة ممنوعة',
  'فتح التشيبس ممنوع',
  'احترام الأعضاء من احترام وان محترم',
  'ممنوع رفع اليد 🚫',
];

/** A leading number / dash the manager may have typed before a rule. */
const RULE_MARKER = /^\s*(?:[0-9٠-٩]{1,2}\s*[.)\-–]|[-•*])\s*/;

/**
 * One rule per line: the stored text is split on new lines **and** on typed
 * numbers («1. … 2. …»), so every rule gets its own ordered row.
 */
export function splitRoomRules(rules: string): string[] {
  return (rules || '')
    .replace(/\r/g, '\n')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?=\s*[0-9٠-٩]{1,2}\s*[.)\-–]\s+)/))
    .map((line) => line.replace(RULE_MARKER, '').trim())
    .filter(Boolean);
}

export function RoomNoticeBoard({
  rules,
  canManage,
  onEditRules,
}: {
  rules: string;
  canManage: boolean;
  onEditRules?: () => void;
}) {
  const list = splitRoomRules(rules);
  const items = list.length ? list : DEFAULT_ROOM_RULES;

  return (
    <section className="room-notice" aria-label="إشعار الغرفة">
      <div className="room-rules-card">
        <header className="room-rules-head">
          <span>إشعار الغرفة 👑</span>
          {canManage && onEditRules ? (
            <button type="button" onClick={onEditRules}>
              تعديل
            </button>
          ) : null}
        </header>
        <ol className="room-rules-list">
          {items.map((rule, index) => (
            <li key={`${rule}-${index}`}>
              <span className="room-rule-no">{index + 1}</span>
              <span className="room-rule-text">{rule}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
