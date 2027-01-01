import { useState } from 'react';
import { Avatar, Icon, Sheet } from '../../lib/ui';
import { LevelBadge, VipBadge } from '../ProgressionBadges';
import { RoyalBadge } from '../RoyalBadge';
import type { RoomPerson } from './types';

const ROLE_LABEL: Record<RoomPerson['role'], string> = {
  owner: 'صاحب الغرفة',
  admin: 'أدمن',
  supervisor: 'مشرف',
  member: 'عضو',
};

/**
 * «قائمة العين» — everyone inside the room after the first five, in real entry
 * order. Search by name or account ID, and tapping a member opens their card.
 */
export function RoomPeopleSheet({
  open,
  others,
  total,
  onClose,
  onOpenUser,
}: {
  open: boolean;
  others: RoomPerson[];
  total: number;
  onClose: () => void;
  onOpenUser: (userId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const list = needle
    ? others.filter(
        (person) =>
          person.displayName.toLowerCase().includes(needle) || person.code.includes(needle)
      )
    : others;

  return (
    <Sheet open={open} onClose={onClose} title={`قائمة العين • ${others.length}`}>
      <div className="room-eye">
        <div className="room-eye-search">
          <Icon name="search" size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث بالاسم أو رقم ID"
            aria-label="بحث عن عضو"
            inputMode="search"
          />
          {query ? (
            <button type="button" onClick={() => setQuery('')} aria-label="مسح البحث">
              <Icon name="x" size={14} />
            </button>
          ) : null}
        </div>

        <div className="room-eye-list">
          {list.map((person) => (
            <button
              key={person.id}
              type="button"
              className={`room-eye-row${person.muted ? ' is-muted' : ''}`}
              onClick={() => {
                onClose();
                onOpenUser(person.id);
              }}
            >
              <span className="room-eye-avatar">
                <Avatar user={{ ...person, online: person.online }} size={32} />
                {person.muted ? (
                  <span className="rp-mute-badge" title="مكتوم" aria-hidden="true">
                    🚫
                  </span>
                ) : null}
              </span>
              <span className="room-eye-info">
                <span className="room-eye-name">
                  <LevelBadge level={person.level} size={13} />
                  <VipBadge vip={person.vip} size={12} />
                  <RoyalBadge tier={person.royalTier} size={20} />
                  <b>{person.displayName}</b>
                  {person.role !== 'member' ? (
                    <em className={`room-eye-role ${person.role}`}>{ROLE_LABEL[person.role]}</em>
                  ) : null}
                </span>
                <span className="room-eye-meta">
                  <span dir="ltr">ID: {person.code}</span>
                  <em className={`room-eye-status${person.online ? ' online' : ''}`}>
                    {person.online ? 'متصل الآن' : 'غير متصل'}
                  </em>
                  {person.muted ? <em className="room-eye-muted">مكتوم</em> : null}
                </span>
              </span>
              <Icon name="arrowLeft" size={15} />
            </button>
          ))}
          {!list.length ? (
            <div className="room-eye-empty">
              {others.length ? 'لا يوجد عضو بهذا الاسم' : 'لا يوجد أعضاء آخرون الآن'}
            </div>
          ) : null}
        </div>

        <div className="room-eye-foot">
          داخل الغرفة الآن: {total} • في الشريط: {Math.min(total, 5)}
        </div>
      </div>
    </Sheet>
  );
}
