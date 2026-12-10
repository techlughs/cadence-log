import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { type AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { dispatchToSlack, generateStandupSummary } from '../services/digest.js';

export const standupsRouter = Router();

standupsRouter.use(requireAuth);

const BLOCKER_CATEGORIES = [
  'none',
  'code_review',
  'ci_cd',
  'api_dependency',
  'infrastructure',
  'requirements',
] as const;

const submitEntrySchema = z.object({
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  yesterdayWork: z.string().min(2).max(1000),
  todayPlan: z.string().min(2).max(1000),
  blockerText: z.string().max(500).optional().default(''),
  blockerCategory: z.enum(BLOCKER_CATEGORIES).optional().default('none'),
});

const digestSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const webhookConfigSchema = z.object({
  slackWebhookUrl: z.string().url().or(z.literal('')),
});

standupsRouter.get('/workspace', async (req: AuthenticatedRequest, res) => {
  const { teamId, memberId } = req.auth!;
  const targetDate =
    typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : new Date().toISOString().slice(0, 10);

  try {
    const teamResult = await pool.query<{
      id: string;
      name: string;
      slack_webhook_url: string | null;
    }>('SELECT id, name, slack_webhook_url FROM teams WHERE id = $1', [teamId]);

    const membersResult = await pool.query<{
      id: string;
      name: string;
      email: string;
      role: string;
    }>('SELECT id, name, email, role FROM members WHERE team_id = $1 ORDER BY created_at ASC', [
      teamId,
    ]);

    const entriesResult = await pool.query<{
      id: string;
      member_id: string;
      member_name: string;
      entry_date: string;
      yesterday_work: string;
      today_plan: string;
      blocker_text: string;
      blocker_category: string;
      blocker_resolved: boolean;
      created_at: string;
    }>(
      `SELECT s.id, s.member_id, m.name AS member_name, s.entry_date::text,
              s.yesterday_work, s.today_plan, s.blocker_text,
              s.blocker_category, s.blocker_resolved, s.created_at
       FROM standup_entries s
       JOIN members m ON m.id = s.member_id
       WHERE s.team_id = $1 AND s.entry_date = $2::date
       ORDER BY s.created_at DESC`,
      [teamId, targetDate]
    );

    const weeklyProgressResult = await pool.query<{
      member_id: string;
      member_name: string;
      checkins_count: string;
      open_blockers: string;
      last_checkin: string | null;
    }>(
      `SELECT m.id AS member_id,
              m.name AS member_name,
              COUNT(s.id)::text AS checkins_count,
              COUNT(s.id) FILTER (WHERE s.blocker_category <> 'none' AND NOT s.blocker_resolved)::text AS open_blockers,
              MAX(s.entry_date)::text AS last_checkin
       FROM members m
       LEFT JOIN standup_entries s
         ON s.member_id = m.id
        AND s.entry_date >= ($2::date - INTERVAL '6 days')
        AND s.entry_date <= $2::date
       WHERE m.team_id = $1
       GROUP BY m.id, m.name
       ORDER BY COUNT(s.id) DESC, m.name ASC`,
      [teamId, targetDate]
    );

    const blockerTrendsResult = await pool.query<{
      blocker_category: string;
      total_count: string;
      unresolved_count: string;
      latest_note: string;
      last_seen: string;
    }>(
      `SELECT blocker_category,
              COUNT(*)::text AS total_count,
              COUNT(*) FILTER (WHERE NOT blocker_resolved)::text AS unresolved_count,
              (ARRAY_AGG(blocker_text ORDER BY entry_date DESC, created_at DESC))[1] AS latest_note,
              MAX(entry_date)::text AS last_seen
       FROM standup_entries
       WHERE team_id = $1
         AND blocker_category <> 'none'
         AND entry_date >= ($2::date - INTERVAL '13 days')
         AND entry_date <= $2::date
       GROUP BY blocker_category
       ORDER BY COUNT(*) DESC, blocker_category ASC`,
      [teamId, targetDate]
    );

    const openBlockersResult = await pool.query<{
      id: string;
      member_name: string;
      entry_date: string;
      blocker_category: string;
      blocker_text: string;
      blocker_resolved: boolean;
    }>(
      `SELECT s.id, m.name AS member_name, s.entry_date::text,
              s.blocker_category, s.blocker_text, s.blocker_resolved
       FROM standup_entries s
       JOIN members m ON m.id = s.member_id
       WHERE s.team_id = $1
         AND s.blocker_category <> 'none'
       ORDER BY s.blocker_resolved ASC, s.entry_date DESC, s.created_at DESC
       LIMIT 20`,
      [teamId]
    );

    const digestResult = await pool.query<{
      id: string;
      digest_date: string;
      summary_text: string;
      slack_dispatched: boolean;
      created_at: string;
    }>(
      `SELECT id, digest_date::text, summary_text, slack_dispatched, created_at
       FROM daily_digests
       WHERE team_id = $1 AND digest_date = $2::date`,
      [teamId, targetDate]
    );

    res.json({
      date: targetDate,
      currentMemberId: memberId,
      team: teamResult.rows[0],
      members: membersResult.rows,
      entries: entriesResult.rows,
      weeklyProgress: weeklyProgressResult.rows.map((r) => ({
        memberId: r.member_id,
        memberName: r.member_name,
        checkinsCount: Number(r.checkins_count),
        openBlockers: Number(r.open_blockers),
        lastCheckin: r.last_checkin,
      })),
      blockerTrends: blockerTrendsResult.rows.map((r) => ({
        category: r.blocker_category,
        totalCount: Number(r.total_count),
        unresolvedCount: Number(r.unresolved_count),
        latestNote: r.latest_note,
        lastSeen: r.last_seen,
      })),
      blockerFeed: openBlockersResult.rows,
      digest: digestResult.rows[0] || null,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load workspace' });
  }
});

standupsRouter.post('/entries', async (req: AuthenticatedRequest, res) => {
  const parsed = submitEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid standup entry payload' });
    return;
  }

  const { teamId, memberId } = req.auth!;
  const entryDate = parsed.data.entryDate || new Date().toISOString().slice(0, 10);
  const trimmedBlocker = parsed.data.blockerText.trim();
  const category = trimmedBlocker.length === 0 ? 'none' : parsed.data.blockerCategory === 'none' ? 'requirements' : parsed.data.blockerCategory;

  try {
    const result = await pool.query(
      `INSERT INTO standup_entries (
         team_id, member_id, entry_date, yesterday_work, today_plan, blocker_text, blocker_category, blocker_resolved
       )
       VALUES ($1, $2, $3::date, $4, $5, $6, $7, FALSE)
       ON CONFLICT (member_id, entry_date)
       DO UPDATE SET
         yesterday_work = EXCLUDED.yesterday_work,
         today_plan = EXCLUDED.today_plan,
         blocker_text = EXCLUDED.blocker_text,
         blocker_category = EXCLUDED.blocker_category,
         blocker_resolved = FALSE
       RETURNING id, entry_date::text, yesterday_work, today_plan, blocker_text, blocker_category, blocker_resolved, created_at`,
      [
        teamId,
        memberId,
        entryDate,
        parsed.data.yesterdayWork.trim(),
        parsed.data.todayPlan.trim(),
        trimmedBlocker,
        category,
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save check-in' });
  }
});

standupsRouter.patch('/entries/:id/resolve', async (req: AuthenticatedRequest, res) => {
  const { teamId } = req.auth!;
  const entryId = req.params.id;

  try {
    const result = await pool.query(
      `UPDATE standup_entries
       SET blocker_resolved = NOT blocker_resolved
       WHERE id = $1 AND team_id = $2
       RETURNING id, blocker_resolved`,
      [entryId, teamId]
    );

    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Standup entry not found' });
      return;
    }

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update blocker state' });
  }
});

standupsRouter.post('/digest', async (req: AuthenticatedRequest, res) => {
  const parsed = digestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid date format' });
    return;
  }

  const { teamId } = req.auth!;
  const targetDate = parsed.data.date || new Date().toISOString().slice(0, 10);

  try {
    const teamResult = await pool.query<{ name: string; slack_webhook_url: string | null }>(
      'SELECT name, slack_webhook_url FROM teams WHERE id = $1',
      [teamId]
    );
    const team = teamResult.rows[0];

    const entriesResult = await pool.query<{
      member_name: string;
      yesterday_work: string;
      today_plan: string;
      blocker_text: string;
      blocker_category: string;
    }>(
      `SELECT m.name AS member_name, s.yesterday_work, s.today_plan, s.blocker_text, s.blocker_category
       FROM standup_entries s
       JOIN members m ON m.id = s.member_id
       WHERE s.team_id = $1 AND s.entry_date = $2::date
       ORDER BY s.created_at ASC`,
      [teamId, targetDate]
    );

    const summaryText = await generateStandupSummary(
      targetDate,
      entriesResult.rows.map((r) => ({
        memberName: r.member_name,
        yesterdayWork: r.yesterday_work,
        todayPlan: r.today_plan,
        blockerText: r.blocker_text,
        blockerCategory: r.blocker_category,
      }))
    );

    const slackDispatched = await dispatchToSlack(
      team.slack_webhook_url,
      team.name,
      targetDate,
      summaryText
    );

    const saved = await pool.query(
      `INSERT INTO daily_digests (team_id, digest_date, summary_text, slack_dispatched)
       VALUES ($1, $2::date, $3, $4)
       ON CONFLICT (team_id, digest_date)
       DO UPDATE SET
         summary_text = EXCLUDED.summary_text,
         slack_dispatched = EXCLUDED.slack_dispatched,
         created_at = NOW()
       RETURNING id, digest_date::text, summary_text, slack_dispatched, created_at`,
      [teamId, targetDate, summaryText, slackDispatched]
    );

    res.status(201).json(saved.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate digest' });
  }
});

standupsRouter.patch('/slack', async (req: AuthenticatedRequest, res) => {
  const parsed = webhookConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid Slack webhook URL' });
    return;
  }

  const { teamId } = req.auth!;
  const url = parsed.data.slackWebhookUrl.trim() || null;

  try {
    const result = await pool.query(
      'UPDATE teams SET slack_webhook_url = $1 WHERE id = $2 RETURNING id, slack_webhook_url',
      [url, teamId]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update Slack webhook' });
  }
});