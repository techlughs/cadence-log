import bcrypt from 'bcryptjs'
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { signToken } from '../middleware/auth.js';

export const authRouter = Router();

const registerSchema = z.object({
    teamName: z.string().min(2).max(80),
    name: z.string().min(2).max(80),
    email: z.string().email(),
    password: z.string().min(8).max(120),
});

const joinSchema = z.object({
    teamId: z.string().uuid(),
    name: z.string().min(2).max(80),
    email: z.string().email(),
    password: z.string().min(8).max(128),
});

const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
});

authRouter.post('/register', async(req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Invalid registration fields' });
        return;
    }

    const { teamName, name, email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();
    const client = await pool.connect();

    try{
       await client.query('BEGIN');
       const existing = await client.query('SELECT id FROM members WHERE email = $1', [normalizedEmail]);
       if (existing.rowCount && existing.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Email is already registered' });
        return;
       }

       const teamResult = await client.query<{ id: string; name: string}>(
        'INSERT INTO teams (name) VALUES ($1) RETURNING id, name',
        [teamName.trim()]
       );
       const team = teamResult.rows[0];
       const passwordHash = await bcrypt.hash(password, 10);

       const memberResult = await client.query<{ id: string; name: string; email: string }> (
        `INSERT INTO members (team_id, name, email, password_hash, role)
        VALUES ($1, $2, $3, $4, 'lead')
        RETURNING id, name, email`,
        [team.id, name.trim(), normalizedEmail, passwordHash]
       );
       const member = memberResult.rows[0];
       await client.query('COMMIT');

       const token = signToken({
        memberId: member.id,
        teamId: team.id,
        email: member.email,
        name: member.name,
       });

       res.status(201).json({
        token,
        member: { id: member.id, name: member.name, email: member.email, teamId: team.id, teamName: team.name},
       });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err instanceof Error ? err.message : 'Registration failed' });
    } finally {
        client.release();
    }
});

authRouter.post('/join', async (req, res) => {
    const parsed = joinSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Invalid join fields' });
        return;
    }

    const { teamId, name, email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    try {
        const teamResult = await pool.query<{ id: string; name: string }>(
            'SELECT id, name FROM teams WHERE id = $1',
            [teamId]
        );
        if (teamResult.rowCount === 0) {
            res.status(404).json({ error: 'Team workspace not found' });
      return;
        }

        const existing = await pool.query('SELECT id FROM members WHERE email = $1', [normalizedEmail]);
        if (existing.rowCount && existing.rowCount > 0) {
            res.status(409).json({ error: 'Email is already registered' });
            return;
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const memberResult = await pool.query<{ id: string; name: string; email: string }>(
            `INSERT INTO members (team_id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'engineer')
       RETURNING id, name, email`,
       [teamId, name.trim(), normalizedEmail, passwordHash]
        );
        const member = memberResult.rows[0];
        const team = teamResult.rows[0];

        const token = signToken({
            memberId: member.id,
            teamId: team.id,
            email: member.email,
            name: member.name,
        });

        res.status(201).json({
            token,
            member: { id: member.id, name: member.name, email: member.email, teamId: team.id, teamName: team.name },
        });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to join team' });
    }
});

authRouter.post('/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Invalid credentials format' });
        return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase().trim();

    try{
        const result = await pool.query<{
            id: string;
            team_id: string;
            name: string;
            email: string;
            password_hash: string;
            team_name: string;
        }>(
            `SELECT m.id, m.team_id, m.name, m.email, m.password_hash, t.name AS team_name
       FROM members m
       JOIN teams t ON t.id = m.team_id
       WHERE m.email = $1`,
       [normalizedEmail]
        );

        if (result.rowCount === 0) {
            res.status(401).json({ error: 'Invalid email or password' });
            return;
        }

        const row = result.rows[0];
        const valid = await bcrypt.compare(parsed.data.password, row.password_hash);
        if (!valid) {
            res.status(401).json({ error: 'Invalid email or password' });
            return;
        }

        const token = signToken({
            memberId: row.id,
            teamId: row.team_id,
            email: row.email,
            name: row.name,
        });

        res.json({
            token,
            member: {
                id: row.id,
                name: row.name,
                email: row.email,
                teamId: row.team_id,
                teamName: row.team_name,
            },
        });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Login failed' });
    }
});