import { useState } from 'react';
import { Avatar, Icon } from '../../lib/ui';

/**
 * بطاقة وكيل معتمد — the reference card.
 *
 * Picture inside a crystal ring, the blue verified badge (which explains itself when
 * tapped), the account ID, the contact handles, the real availability and rating, and
 * three separate contact buttons plus «طلب شحن». Every value comes from the server's
 * public agency payload; nothing financial about the agency is exposed here.
 */
export interface PublicAgent {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  whatsapp: string | null;
  telegram: string | null;
  verified: boolean;
  available: boolean;
  online: boolean;
  rating: { average: number | null; count: number };
}

function waLink(value: string): string {
  const digits = value.replace(/[^\d]/g, '');
  return `https://wa.me/${digits}`;
}

function tgLink(value: string): string {
  const handle = value.replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, '').trim();
  return `https://t.me/${handle}`;
}

export function AgentCard({
  agent,
  onRequest,
  onMessage,
}: {
  agent: PublicAgent;
  onRequest: (agent: PublicAgent) => void;
  onMessage: (agent: PublicAgent) => void;
}) {
  const [badgeOpen, setBadgeOpen] = useState(false);

  return (
    <article className="tp-acard">
      <div className="tp-acard-top">
        <span className="tp-acard-avatar">
          <Avatar
            user={{ displayName: agent.displayName, avatarUrl: agent.avatarUrl }}
            size={68}
            id={agent.id}
          />
        </span>
        <div className="tp-acard-body">
          <div className="tp-acard-name">
            <span>{agent.displayName || 'وكيل شحن'}</span>
            {agent.verified ? (
              <button
                type="button"
                className="tp-verify"
                aria-label="وكيل معتمد"
                onClick={() => setBadgeOpen((open) => !open)}
              />
            ) : null}
          </div>
          <div className="tp-acard-id">ID {agent.username}</div>
          {agent.verified ? (
            <span className="tp-acard-tag">
              <Icon name="shield" size={11} /> وكيل معتمد من يلا فون
            </span>
          ) : null}
          <div className="tp-avail">
            <i className={agent.available ? 'on' : ''} />
            {agent.available ? (agent.online ? 'متاح الآن' : 'متاح') : 'غير متاح'}
            {agent.rating.count > 0 ? (
              <span className="tp-rating" style={{ marginInlineStart: 8 }}>
                <Icon name="star" size={11} /> {agent.rating.average} ({agent.rating.count})
              </span>
            ) : (
              <span className="tiny muted" style={{ marginInlineStart: 8 }}>
                بلا تقييمات بعد
              </span>
            )}
          </div>
        </div>
      </div>

      {badgeOpen ? (
        <p className="tiny muted" style={{ margin: '10px 0 0' }}>
          وكيل شحن رسمي معتمد من يلا فون — التوثيق تمنحه الإدارة فقط.
        </p>
      ) : null}

      {agent.bio ? (
        <p className="tiny muted" style={{ margin: '8px 0 0' }}>
          {agent.bio}
        </p>
      ) : null}

      <div className="tp-acard-actions">
        {agent.whatsapp ? (
          <a className={`tp-contact wa`} href={waLink(agent.whatsapp)} target="_blank" rel="noreferrer">
            <Icon name="phone" size={15} /> واتساب
          </a>
        ) : (
          <span className="tp-contact off">
            <Icon name="phone" size={15} /> واتساب
          </span>
        )}
        {agent.telegram ? (
          <a className={`tp-contact tg`} href={tgLink(agent.telegram)} target="_blank" rel="noreferrer">
            <Icon name="send" size={15} /> تليجرام
          </a>
        ) : (
          <span className="tp-contact off">
            <Icon name="send" size={15} /> تليجرام
          </span>
        )}
        <button type="button" className="tp-contact" onClick={() => onMessage(agent)}>
          <Icon name="chat" size={15} /> رسالة
        </button>
      </div>

      <button
        type="button"
        className="btn btn-primary tp-acard-request"
        onClick={() => onRequest(agent)}
        disabled={!agent.available}
      >
        <Icon name="sparkle" size={15} /> {agent.available ? 'طلب شحن' : 'غير متاح حالياً'}
      </button>
    </article>
  );
}
