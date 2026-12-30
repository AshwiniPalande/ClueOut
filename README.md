# ClueOut
Run: `npm install`, then `npm start`, and open http://localhost:3000 (Node 18+).
For phones, deploy to a Node host with WebSocket support and share the invite link.

3-40 players. Vote out the person with the different word (+2 per correct voter).
If they escape they get +3. If caught, they can guess your word to steal +2.
Rooms live in memory, so a server restart ends games.

Tests: `npm test` (scoring rules plus a three-player round over real sockets).
