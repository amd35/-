import { Router } from 'express';
import { one, q } from '../db';
import { reqUser, requireAuth } from '../auth';
import { PERSONA_COLUMNS, personaReply, toPersona, type PersonaRow } from '../aiPersonas';
import { HttpError, asyncHandler, intParam } from '../utils';

/**
 * AI companions API (مكالمات الذكاء الاصطناعي).
 * Personas are virtual — no accounts, no billing — so these routes never touch
 * wallets or the calls ledger; they only keep favourites and call history.
 */
const router = Router();
router.use(requireAuth());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function personaId(raw: unknown): string {
  const id = String(raw || '');
  if (!UUID.test(id)) throw new HttpError(404, 'Persona not found', 'persona_not_found');
  return id;
}

router.get(
  '/personas',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const search = String(req.query.q || '').trim();
    const gender = String(req.query.gender || 'all');
    const favoritesOnly = String(req.query.favorite || '') === '1';
    const limit = intParam(req.query.limit, 60, 1, 120);
    const offset = intParam(req.query.offset, 0, 0, 100_000);

    const params: unknown[] = [me];
    let where = 'WHERE p.is_active = true';
    if (gender === 'female' || gender === 'male') {
      params.push(gender);
      where += ` AND p.gender = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (p.name ILIKE $${params.length} OR p.dialect ILIKE $${params.length}
                  OR p.personality ILIKE $${params.length})`;
    }
    if (favoritesOnly) where += ' AND f.user_id IS NOT NULL';

    const counted = await one<{ count: number }>(
      `SELECT count(*)::int AS count FROM ai_personas p
         LEFT JOIN ai_persona_favorites f ON f.persona_id = p.id AND f.user_id = $1
       ${where}`,
      params
    );

    params.push(limit, offset);
    const rows = await q<PersonaRow & { is_favorite: boolean }>(
      `SELECT ${PERSONA_COLUMNS.split(', ').map((col) => `p.${col}`).join(', ')},
              (f.user_id IS NOT NULL) AS is_favorite
         FROM ai_personas p
         LEFT JOIN ai_persona_favorites f ON f.persona_id = p.id AND f.user_id = $1
       ${where}
       ORDER BY p.sort_order, p.name
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      personas: rows.map((row) => ({ ...toPersona(row), isFavorite: row.is_favorite })),
      total: Number(counted?.count ?? 0),
    });
  })
);

router.get(
  '/personas/random',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const gender = String(req.query.gender || 'female');
    const exclude = String(req.query.exclude || '');
    const rows = await q<PersonaRow & { is_favorite: boolean }>(
      `SELECT ${PERSONA_COLUMNS.split(', ').map((col) => `p.${col}`).join(', ')},
              (f.user_id IS NOT NULL) AS is_favorite
         FROM ai_personas p
         LEFT JOIN ai_persona_favorites f ON f.persona_id = p.id AND f.user_id = $1
       WHERE p.is_active = true AND p.gender = $2 ${UUID.test(exclude) ? 'AND p.id <> $3' : ''}
       ORDER BY random() LIMIT 1`,
      UUID.test(exclude) ? [me, gender, exclude] : [me, gender]
    );
    if (!rows.length) {
      throw new HttpError(404, 'No AI companion available for this filter', 'no_persona_available');
    }
    res.json({ persona: { ...toPersona(rows[0]), isFavorite: rows[0].is_favorite } });
  })
);

router.get(
  '/personas/:id',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.params.id);
    const row = await one<PersonaRow & { is_favorite: boolean }>(
      `SELECT ${PERSONA_COLUMNS.split(', ').map((col) => `p.${col}`).join(', ')},
              (f.user_id IS NOT NULL) AS is_favorite
         FROM ai_personas p
         LEFT JOIN ai_persona_favorites f ON f.persona_id = p.id AND f.user_id = $1
       WHERE p.id = $2`,
      [me, id]
    );
    if (!row) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    res.json({ persona: { ...toPersona(row), isFavorite: row.is_favorite } });
  })
);

router.post(
  '/personas/:id/favorite',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.params.id);
    const exists = await one<{ id: string }>('SELECT id FROM ai_personas WHERE id = $1', [id]);
    if (!exists) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    const removed = await q<{ persona_id: string }>(
      'DELETE FROM ai_persona_favorites WHERE user_id = $1 AND persona_id = $2 RETURNING persona_id',
      [me, id]
    );
    if (removed.length) {
      res.json({ favorite: false });
      return;
    }
    await q(
      'INSERT INTO ai_persona_favorites (user_id, persona_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [me, id]
    );
    res.json({ favorite: true });
  })
);

router.get(
  '/favorites',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const rows = await q<PersonaRow>(
      `SELECT ${PERSONA_COLUMNS.split(', ').map((col) => `p.${col}`).join(', ')}
         FROM ai_persona_favorites f
         JOIN ai_personas p ON p.id = f.persona_id AND p.is_active = true
       WHERE f.user_id = $1
       ORDER BY f.created_at DESC`,
      [me]
    );
    res.json({ personas: rows.map((row) => ({ ...toPersona(row), isFavorite: true })) });
  })
);

router.get(
  '/calls',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const limit = intParam(req.query.limit, 30, 1, 100);
    const rows = await q<{
      id: string;
      kind: string;
      mode: string;
      seconds: number;
      turns: number;
      started_at: string;
      ended_at: string | null;
      persona_id: string;
      name: string;
      look: Record<string, unknown> | null;
    }>(
      `SELECT c.id, c.kind, c.mode, c.seconds, c.turns, c.started_at, c.ended_at,
              p.id AS persona_id, p.name, p.look
         FROM ai_calls c
         JOIN ai_personas p ON p.id = c.persona_id
       WHERE c.user_id = $1
       ORDER BY c.started_at DESC
       LIMIT $2`,
      [me, limit]
    );
    res.json({
      calls: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        mode: row.mode,
        seconds: row.seconds,
        turns: row.turns,
        startedAt: row.started_at,
        endedAt: row.ended_at,
        persona: { id: row.persona_id, name: row.name, look: row.look ?? {} },
      })),
    });
  })
);

router.post(
  '/calls',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.body?.personaId);
    const kind = String(req.body?.kind || 'video') === 'voice' ? 'voice' : 'video';
    const mode = String(req.body?.mode || 'voice') === 'text' ? 'text' : 'voice';
    const row = await one<PersonaRow>(
      `SELECT ${PERSONA_COLUMNS} FROM ai_personas WHERE id = $1 AND is_active = true`,
      [id]
    );
    if (!row) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    const persona = toPersona(row);
    const created = await one<{ id: string; started_at: string }>(
      'INSERT INTO ai_calls (user_id, persona_id, kind, mode) VALUES ($1, $2, $3, $4) RETURNING id, started_at',
      [me, id, kind, mode]
    );
    res.status(201).json({
      call: { id: created?.id, startedAt: created?.started_at, kind, mode },
      persona,
      greeting: persona.greeting,
    });
  })
);

router.patch(
  '/calls/:id',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.params.id);
    const seconds = intParam(req.body?.seconds, 0, 0, 86_400);
    const turns = intParam(req.body?.turns, 0, 0, 10_000);
    const ended = req.body?.ended === true;
    const rows = await q<{ id: string }>(
      `UPDATE ai_calls
          SET seconds = GREATEST(seconds, $3), turns = GREATEST(turns, $4),
              ended_at = CASE WHEN $5 THEN now() ELSE ended_at END
        WHERE id = $1 AND user_id = $2
        RETURNING id`,
      [id, me, seconds, turns, ended]
    );
    if (!rows.length) throw new HttpError(404, 'Call not found', 'call_not_found');
    res.json({ ok: true });
  })
);

router.post(
  '/calls/:id/reply',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const id = personaId(req.params.id);
    const text = String(req.body?.text || '').trim().slice(0, 500);
    if (!text) throw new HttpError(400, 'Say something first', 'empty_message');
    const call = await one<{ persona_id: string }>(
      'SELECT persona_id FROM ai_calls WHERE id = $1 AND user_id = $2',
      [id, me]
    );
    if (!call) throw new HttpError(404, 'Call not found', 'call_not_found');
    const row = await one<PersonaRow>(`SELECT ${PERSONA_COLUMNS} FROM ai_personas WHERE id = $1`, [
      call.persona_id,
    ]);
    if (!row) throw new HttpError(404, 'Persona not found', 'persona_not_found');

    const history = Array.isArray(req.body?.history)
      ? (req.body.history as Array<{ role?: string; content?: string }>)
          .filter((item) => (item?.role === 'user' || item?.role === 'assistant') && item?.content)
          .map((item) => ({
            role: item.role as 'user' | 'assistant',
            content: String(item.content).slice(0, 500),
          }))
      : [];

    const reply = await personaReply(toPersona(row), text, history);
    await q('UPDATE ai_calls SET turns = turns + 1 WHERE id = $1', [id]);
    res.json(reply);
  })
);

export default router;
