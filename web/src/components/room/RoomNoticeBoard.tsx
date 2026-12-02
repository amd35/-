import { Icon } from '../../lib/ui';

/**
 * «لوحة الترحيب» و«إشعار الغرفة» — under the seats, exactly where the reference
 * puts them: the welcome card in the middle and the rules card on the right.
 */
export const DEFAULT_ROOM_RULES = [
  'قوانين الرووم',
  'اتخاذ ممنوع 🚫',
  'شتيمة زايدة ممنوعة',
  'فتح التشيبس ممنوع',
  'احترام الأعضاء من احترام وان محترم',
  'ممنوع رفع اليد 🚫',
];

export function RoomNoticeBoard({
  roomName,
  memberCount,
  rules,
  canManage,
  onEditRules,
}: {
  roomName: string;
  memberCount: number;
  rules: string;
  canManage: boolean;
  onEditRules?: () => void;
}) {
  const list = (rules || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-•*\d.)]+\s*/, '').trim())
    .filter(Boolean);
  const items = list.length ? list : DEFAULT_ROOM_RULES;

  return (
    <section className="room-notice" aria-label="ترحيب الغرفة وقوانينها">
      <div className="room-welcome">
        <header className="room-welcome-head">
          <Icon name="users" size={15} />
          <span>يلا فون دردشة - دخل الغرفة</span>
        </header>
        <p className="room-welcome-body">
          <Icon name="volume" size={14} />
          <span>
            مرحباً بكم في غرفة {roomName}، يرجى احترام بعضكم البعض والالتزام بالقوانين 💗
          </span>
        </p>
        <span className="room-welcome-count">{memberCount} عضو في الغرفة</span>
      </div>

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
            <li key={`${rule}-${index}`}>{rule}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}
