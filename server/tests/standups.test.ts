import 'dotenv/config';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { initDb, pool } from '../src/db/index.js';

const app = createApp();

beforeAll(async () => {
    await initDb();
});

afterAll(async () => {
    await pool.end();
})

describe('CadenceLog Standup & Blocker Trend API', () => {
    it('registers a team, records daily check-ins, aggregates recurring blocker trends and generates a digest', async () => {
        const suffix = Date.now();
        const leadEmail = `lead_${suffix}@acme.dev`;
        const devEmail = `dev_${suffix}@acme.dev`;

        const regRes = await request(app).post('/api/auth/register').send({
      teamName: `Platform Core ${suffix}`,
      name: 'Nancy Wangare',
      email: leadEmail,
      password: 'Password123!',
    });

        expect(regRes.status).toBe(201);
        const leadToken = regRes.body.token as string;
        const teamId = regRes.body.member.teamId as string;

        const joinRes = await request(app).post('/api/auth/join').send({
            teamId,
            name: 'Brian Levy',
            email: devEmail,
            password: 'Password123!',
        });

        expect(joinRes.status).toBe(201);
        const devToken = joinRes.body.token as string;

        const today = new Date().toISOString().slice(0, 10);

        const entry1 = await request(app)
        .post('/api/standups/entries')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
            entryDate: today,
            yesterdayWork: 'Shipped JWT auth middleware and schema migrations',
            todayPlan: 'Wire webhook retry queue',
            blockerText: 'Staging Docker runner timing out on integration stage',
            blockerCategory: 'ci_cd',
        });
        expect(entry1.status).toBe(201);

        const entry2 = await request(app)
          .post('/api/standups/entries')
          .set('Authorization', `Bearer ${devToken}`)
          .send({
            entryDate: today,
            yesterdayWork: 'Built blocker aggregation query',
            todayPlan: 'Implement weekly progress table',
            blockerText: 'GitHub Actions cache eviction slowing builds',
            blockerCategory: 'ci_cd',
          });
          expect(entry2.status).toBe(201);

          const digestRes = await request(app)
          .post('/api/standups/digest')
          .set('Authorization', `Bearer ${leadToken}`)
          .send({ date: today });

          expect(digestRes.status).toBe(201);
          expect(digestRes.body.summary_text).toContain('Nancy Wangare');
          expect(digestRes.body.summary_text).toContain('Brian Levy');

          const workspaceRes = await request(app)
          .get(`/api/standups/workspace?date=${today}`)
          .set('Authorization', `Bearer ${leadToken}`);

          expect(workspaceRes.status).toBe(200);
          expect(workspaceRes.body.entries).toHaveLength(2);
          expect(workspaceRes.body.blockerTrends[0]).toMatchObject({
            category: 'ci_cd',
            totalCount: 2,
            unresolvedCount: 2,
          });

          const resolveRes = await request(app)
          .patch(`/api/standups/entries/${entry1.body.id}/resolve`)
          .set('Authorization', `Bearer ${leadToken}`);

          expect(resolveRes.status).toBe(200);
          expect(resolveRes.body.blocker_resolved).toBe(true);
    });
});