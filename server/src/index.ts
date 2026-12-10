import 'dotenv/config';
import { createApp } from './app.js';
import { initDb } from './db/index.js';

const port = Number(process.env.PORT || 4100);

async function start() {
    await initDb();
    const app = createApp();
    app.listen(port, () => {
        console.log(`CadenceLog server listening on http://localhost:${port}`);
    });
}

start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
});