import './env.ts';
import { createApp } from './app.ts';
import { prisma } from './db.ts';
import { GameDataError, loadGameData, setGameData } from './gameData.ts';
import { attachChat } from './realtime.ts';

try {
  setGameData(loadGameData());
} catch (err) {
  if (err instanceof GameDataError) {
    console.error(`\nThere's a problem in server/data/:\n\n${err.message}\n\nFix it and save; the server will restart.\n`);
    process.exit(1);
  }
  throw err;
}

const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 3001);
const app = createApp({ serveClient: production });

const server = app.listen(port, () => {
  console.log(production ? `Listening on http://localhost:${port}` : `API listening on http://localhost:${port}`);
});
const io = attachChat(server);

async function shutdown() {
  await io.close(); // also closes the http server
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
