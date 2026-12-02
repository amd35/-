import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin } from '../auth';
import { PERSONA_COLUMNS, toPersona, type PersonaRow } from '../aiPersonas';
import { HttpError, asyncHandler, intParam } from '../utils';

/** Admin control of the AI companions library: add, edit, disable. */
const router = Router();
router.use(requireAdmin());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get(
  '/ai-personas',
  asyncHandler(async (req, res) => {
    const search = String(req.query.q || '').trim();
    const status = String(req.query.status || 'all');
    const limit = intParam(req.query.limit, 60, 1, 200);
    const offset = intParam(req.query.offset, 0, 0, 100_000);

    const params: unknown[] = [];
    let where = 'WHERE true';
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (name ILIKE $${params.length} OR code ILIKE $${params.length})`;
    }
    if (status === 'active') where += ' AND is_active = true';
    if (status === 'disabled') where += ' AND is_active = false';

    const counted = await one<{ count: number }>(
      `SELECT count(*)::int AS count FROM ai_personas ${where}`,
      params
    );
    params.push(limit, offset);
    const rows = await q<PersonaRow>(
      `SELECT ${PERSONA_COLUMNS} FROM ai_personas ${where}
       ORDER BY is_active DESC, sort_order, name
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    const stats = await one<{ total: string; active: string; calls: string }>(
      `SELECT (SELECT count(*)::text FROM ai_personas) AS total,
              (SELECT count(*)::text FROM ai_personas WHERE is_active) AS active,
              (SELECT count(*)::text FROM ai_calls) AS calls`
    );
    res.json({
      personas: rows.map(toPersona),
      total: Number(counted?.count ?? 0),
      stats: {
        total: Number(stats?.total ?? 0),
        active: Number(stats?.active ?? 0),
        calls: Number(stats?.calls ?? 0),
      },
    });
  })
);

function lookFrom(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  return value as Record<string, unknown>;
}

router.post(
  '/ai-personas',
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) throw new HttpError(400, 'Persona name is required', 'missing_name');
    const code = `custom-${Date.now().toString(36)}`;
    const look = lookFrom(req.body?.look) ?? {
      skin: '#f1c9ab',
      hair: '#3b2416',
      hairStyle: 1,
      eyes: '#3a2a1f',
      lips: '#c2557a',
      outfit: '#7c3aed',
      bg1: '#2a1140',
      bg2: '#0f0a18',
      accessory: 1,
      blush: 0.2,
    };
    const row = await one<PersonaRow>(
      `INSERT INTO ai_personas
         (code, name, gender, age, country, dialect, personality, style, greeting,
          voice_pitch, voice_rate, voice_hint, look, avatar_url, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)
       RETURNING ${PERSONA_COLUMNS}`,
      [
        code,
        name,
        String(req.body?.gender || 'female') === 'male' ? 'male' : 'female',
        intParam(req.body?.age, 22, 18, 99),
        String(req.body?.country || 'العراق'),
        String(req.body?.dialect || 'بغدادية'),
        String(req.body?.personality || ''),
        String(req.body?.style || ''),
        String(req.body?.greeting || ''),
        Number(req.body?.voicePitch ?? 1),
        Number(req.body?.voiceRate ?? 1),
        String(req.body?.voiceHint || 'دافئ'),
        JSON.stringify(look),
        req.body?.avatarUrl ? String(req.body.avatarUrl) : null,
        req.body?.isActive !== false,
      ]
    );
    res.status(201).json({ persona: row ? toPersona(row) : null });
  })
);

router.patch(
  '/ai-personas/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || '');
    if (!UUID.test(id)) throw new HttpError(404, 'Persona not found', 'persona_not_found');
    const current = await one<PersonaRow>(`SELECT ${PERSONA_COLUMNS} FROM ai_personas WHERE id = $1`, [
      id,
    ]);
    if (!current) throw new HttpError(404, 'Persona not found', 'persona_not_found');

    const body = req.body ?? {};
    const next = {
      name: body.name !== undefined ? String(body.name).trim() || current.name : current.name,
      gender: body.gender !== undefined ? (String(body.gender) === 'male' ? 'male' : 'female') : current.gender,
      age: body.age !== undefined ? intParam(body.age, current.age, 18, 99) : current.age,
      country: body.country !== undefined ? String(body.country) : current.country,
      dialect: body.dialect !== undefined ? String(body.dialect) : current.dialect,
      personality: body.personality !== undefined ? String(body.personality) : current.personality,
      style: body.style !== undefined ? String(body.style) : current.style,
      greeting: body.greeting !== undefined ? String(body.greeting) : current.greeting,
      voicePitch: body.voicePitch !== undefined ? Number(body.voicePitch) : Number(current.voice_pitch),
      voiceRate: body.voiceRate !== undefined ? Number(body.voiceRate) : Number(current.voice_rate),
      voiceHint: body.voiceHint !== undefined ? String(body.voiceHint) : current.voice_hint,
      look: body.look !== undefined ? lookFrom(body.look) ?? current.look : current.look,
      avatarUrl: body.avatarUrl !== undefined ? (body.avatarUrl ? String(body.avatarUrl) : null) : current.avatar_url,
      isActive: body.isActive !== undefined ? body.isActive === true : current.is_active,
      sortOrder: body.sortOrder !== undefined ? intParam(body.sortOrder, 0, 0, 100_000) : 0,
      bio: body.bio !== undefined ? String(body.bio) : current.bio,
      tone: body.tone !== undefined ? String(body.tone) : current.tone,
      interests:
        body.interests !== undefined
          ? (Array.isArray(body.interests) ? body.interests : String(body.interests).split(','))
              .map((item: unknown) => String(item).trim())
              .filter(Boolean)
              .slice(0, 12)
          : current.interests ?? [],
      traits:
        body.traits !== undefined
          ? (Array.isArray(body.traits) ? body.traits : String(body.traits).split(','))
              .map((item: unknown) => String(item).trim())
              .filter(Boolean)
              .slice(0, 8)
          : current.traits ?? [],
    };

    const row = await one<PersonaRow>(
      `UPDATE ai_personas
          SET name = $2, gender = $3, age = $4, country = $5, dialect = $6, personality = $7,
              style = $8, greeting = $9, voice_pitch = $10, voice_rate = $11, voice_hint = $12,
              look = $13::jsonb, avatar_url = $14, is_active = $15, sort_order = $16,
              bio = $17, tone = $18, interests = $19::text[], traits = $20::text[]
        WHERE id = $1
        RETURNING ${PERSONA_COLUMNS}`,
      [
        id,
        next.name,
        next.gender,
        next.age,
        next.country,
        next.dialect,
        next.personality,
        next.style,
        next.greeting,
        next.voicePitch,
        next.voiceRate,
        next.voiceHint,
        JSON.stringify(next.look ?? {}),
        next.avatarUrl,
        next.isActive,
        next.sortOrder,
        next.bio,
        next.tone,
        `{${next.interests.join(',')}}`,
        `{${next.traits.join(',')}}`,
      ]
    );
    res.json({ persona: row ? toPersona(row) : null });
  })
);

export default router;
