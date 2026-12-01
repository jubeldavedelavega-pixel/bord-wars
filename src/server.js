const express = require('express');
const cors = require('cors');
const app = express();
app.use(cors());
app.use(express.json());

let questionSets = [];
let sessions = [];
let nextQsId = 1;

const err = (res, status, code, message) => res.status(status).json({ error: { code, message } });

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'bord-wars-api', time: new Date().toISOString() });
});

app.get('/game-info', (req, res) => {
  res.json({
    name: 'Bord Wars',
    slug: 'bord-wars',
    developer: 'jubeldavedelavega-pixel',
    description: '30-player quiz strategy game. Players are randomly assigned to two hidden teams, answer simultaneously each round, and earn pawn movement for every correct answer.',
    players: { min: 2, max: 30 },
    mechanics: ['hidden-teams', 'simultaneous-answers', 'pawn-movement', 'quiz-strategy']
  });
});

app.get('/results', (req, res) => {
  const key = req.header('X-Hub-Key') || req.query.key;
  if (key !== 'demo-hub-key-change-me') return err(res, 401, 'UNAUTHORIZED', 'Invalid hub key');
  res.json({ results: [], since: req.query.since || null, count: 0 });
});// --- QUESTION SETS ---
app.get('/api/v1/question-sets', (req, res) => {
  res.json({ questionSets, count: questionSets.length });
});
app.get('/api/v1/question-sets/:id', (req, res) => {
  const qs = questionSets.find(x => x.id === req.params.id);
  if (!qs) return err(res, 404, 'NOT_FOUND', 'Question set not found');
  res.json(qs);
});app.patch('/api/v1/question-sets/:id', (req, res) => {
  const qs = questionSets.find(x => x.id === req.params.id);
  if (!qs) return err(res, 404, 'NOT_FOUND', 'Question set not found');
  if (req.body.title) qs.title = req.body.title;
  if (req.body.questions) qs.questions = req.body.questions;
  res.json(qs);
});app.delete('/api/v1/question-sets/:id', (req, res) => {
  const idx = questionSets.findIndex(x => x.id === req.params.id);
  if (idx === -1) return err(res, 404, 'NOT_FOUND', 'Question set not found');
  questionSets.splice(idx, 1);
  res.json({ ok: true });
});app.post('/api/v1/sessions', (req, res) => {
  const { questionSetId, playerName } = req.body;
  const qs = questionSets.find(x => x.id === questionSetId);
  if (!qs) return err(res, 404, 'NOT_FOUND', 'Question set not found');
  const session = { id: Date.now().toString(), questionSetId, playerName, score: 0, createdAt: new Date().toISOString() };
  sessions.push(session);
  res.status(201).json(session);
});app.get('/api/v1/sessions/:id', (req, res) => {
  const s = sessions.find(x => x.id === req.params.id);
  if (!s) return err(res, 404, 'NOT_FOUND', 'Session not found');
  res.json(s);
});app.post('/api/v1/sessions/:id/answer', (req, res) => {
  const s = sessions.find(x => x.id === req.params.id);
  if (!s) return err(res, 404, 'NOT_FOUND', 'Session not found');
  const qs = questionSets.find(x => x.id === s.questionSetId);
  const q = qs.questions[req.body.questionIndex];
  if (!q) return err(res, 404, 'NOT_FOUND', 'Question not found');
  const correct = q.answer === req.body.answer;
  if (correct) s.score += 10;
  res.json({ correct, score: s.score });
});app.listen(3000, () => console.log('Server running on 3000'));