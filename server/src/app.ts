import cors from 'cors';
import express from 'express';
import { authRouter } from './routes/auth.js';
import { standupsRouter } from './routes/standups.js';

export function createApp() {
    const app = express();

    app.use(cors());
    app.use(express.json());

    app.get('/api/health', (_req, res) => {
        res.json({ status: 'ok'});
    });

    app.use('/api/auth', authRouter);
    app.use('/api/standups', standupsRouter);

    return app;
}