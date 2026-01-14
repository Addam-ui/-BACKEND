# Subathon backend (Node + WS + StreamElements)

## Lokálně
1) npm install
2) zkopíruj .env.example -> .env a doplň STREAMELEMENTS_TOKEN
3) npm start

Health check: http://localhost:3000/health

## StreamElements Custom Widget (JS)
- posílej POST na: https://TVŮJ_BACKEND/api/streamelements
- hlavička: Authorization: Bearer <STREAMELEMENTS_TOKEN>

## Frontend (Netlify)
- do configu nastav wsUrl: wss://TVŮJ_BACKEND
