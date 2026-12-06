const express = require('express');
const cors = require('cors');
const app = express();
app.use(cors());
app.use(express.json());

let questionSets = [];
let sessions = [];
let nextSessionId = 1;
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
function toPublicQs(qs) {
  return {
    ...qs,
    questions: (qs.questions || []).map(q => {
      const { correctIndex, answer, ...rest } = q;
      return rest;
    })
  };
}

app.get('/api/v1/question-sets', (req, res) => {
  let { page = '1', limit = '10', sort = 'createdAt', order = 'desc', q = '' } = req.query;
  page = Math.max(1, parseInt(page) || 1);
  limit = Math.min(50, Math.max(1, parseInt(limit) || 10));
  const allowedSort = ['title', 'createdAt', 'updatedAt'];
  if (!allowedSort.includes(sort)) sort = 'createdAt';
  order = order === 'asc' ? 'asc' : 'desc';
  let filtered = [...questionSets];
  if (q) {
    const needle = String(q).toLowerCase();
    filtered = filtered.filter(x => String(x.title || '').toLowerCase().includes(needle));
  }
  filtered.sort((a, b) => {
    const av = a[sort] ?? ''; const bv = b[sort] ?? '';
    const cmp = String(av).localeCompare(String(bv));
    return order === 'asc' ? cmp : -cmp;
  });
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const data = filtered.slice(start, start + limit).map(toPublicQs);
  res.json({ data, meta: { page, limit, total, totalPages } });
});
app.post('/api/v1/question-sets', (req, res) => {
  const { title, questions = [] } = req.body || {};
  if (!title || typeof title !== 'string' || !title.trim()) {
    return err(res, 400, 'VALIDATION_ERROR', 'title is required');
  }
  if (!Array.isArray(questions)) {
    return err(res, 400, 'VALIDATION_ERROR', 'questions must be an array');
  }
  if (questions.length > 50) {
    return err(res, 400, 'VALIDATION_ERROR', 'questions max 50 per set');
  }
  // Validate lahat muna bago mag-save (parang transaction)
  const cleanQuestions = [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i] || {};
    const text = q.text || q.question;
    if (!text || typeof text !== 'string' || !text.trim()) {
      return err(res, 400, 'VALIDATION_ERROR', `questions[${i}].text is required`);
    }
    if (!Array.isArray(q.options) || q.options.length < 2) {
      return err(res, 400, 'VALIDATION_ERROR', `questions[${i}].options must have at least 2 options`);
    }
    const correctIndex = q.correctIndex ?? q.correctOptionIndex ?? q.answerIndex;
    if (typeof correctIndex !== 'number' || correctIndex < 0 || correctIndex >= q.options.length) {
      return err(res, 400, 'VALIDATION_ERROR', `questions[${i}].correctIndex is invalid`);
    }
    cleanQuestions.push({
      id: `q${i + 1}`,
      text: text.trim(),
      options: q.options,
      correctIndex,
      points: typeof q.points === 'number' ? q.points : 10,
    });
  }
  const now = new Date().toISOString();
  const qs = {
    id: String(nextQsId++),
    title: title.trim(),
    questions: cleanQuestions,
    createdAt: now,
    updatedAt: now,
  };
  questionSets.push(qs);
  res.status(201).json(qs);
});

app.get('/api/v1/question-sets/:id', (req, res) => {
  const qs = questionSets.find(x => x.id === req.params.id);
  if (!qs) return err(res, 404, 'NOT_FOUND', 'Question set not found');
  res.json(toPublicQs(qs));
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
  const { questionSetId, playerName } = req.body || {};
  if (!questionSetId) return err(res, 400, 'VALIDATION_ERROR', 'questionSetId is required');
  if (!playerName || typeof playerName !== 'string' || !playerName.trim()) {
    return err(res, 400, 'VALIDATION_ERROR', 'playerName is required');
  }
  const qs = questionSets.find(x => x.id === String(questionSetId));
  if (!qs) return err(res, 404, 'NOT_FOUND', 'Question set not found');
  const now = new Date().toISOString();
  const session = {
    id: String(nextSessionId++),
    questionSetId: qs.id,
    playerName: playerName.trim(),
    score: 0,
    status: 'active',
    answers: [],
    totalQuestions: qs.questions.length,
    answeredCount: 0,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
  sessions.push(session);
  res.status(201).json(session);
});

app.get('/api/v1/sessions/:id', (req, res) => {
  const s = sessions.find(x => x.id === req.params.id);
  if (!s) return err(res, 404, 'NOT_FOUND', 'Session not found');
  res.json(s);
});

app.post('/api/v1/sessions/:id/answer', (req, res) => {
  const s = sessions.find(x => x.id === req.params.id);
  if (!s) return err(res, 404, 'NOT_FOUND', 'Session not found');
  if (s.status !== 'active') {
    return err(res, 400, 'SESSION_FINISHED', 'Session already finished');
  }
  const qs = questionSets.find(x => x.id === s.questionSetId);
  if (!qs) return err(res, 404, 'NOT_FOUND', 'Question set not found');

  const body = req.body || {};
  // Support questionIndex o questionId
  let qIndex = body.questionIndex ?? body.questionIdx ?? body.index;
  let q = null;
  if (typeof qIndex === 'number') {
    q = qs.questions[qIndex];
  } else if (body.questionId) {
    qIndex = qs.questions.findIndex(x => x.id === body.questionId);
    if (qIndex !== -1) q = qs.questions[qIndex];
  }
  if (!q) return err(res, 404, 'NOT_FOUND', 'Question not found');

  // Bawal ulitin - anti-cheat
  if (s.answers.some(a => a.questionIndex === qIndex)) {
    return err(res, 400, 'ALREADY_ANSWERED', 'Question already answered');
  }

  // Support selectedIndex / answerIndex / answer (number = index, string = option text)
  let selected = body.selectedIndex ?? body.answerIndex ?? body.selected ?? body.answer;
  if (typeof selected === 'string' && !isNaN(Number(selected))) selected = Number(selected);
  if (typeof selected === 'string') {
    selected = q.options.indexOf(selected);
  }
  if (typeof selected !== 'number' || selected < 0 || selected >= q.options.length) {
    return err(res, 400, 'VALIDATION_ERROR', 'selectedIndex is invalid');
  }

  const correct = selected === q.correctIndex;
  const pointsEarned = correct ? (typeof q.points === 'number' ? q.points : 10) : 0;
  if (correct) s.score += pointsEarned;

  s.answers.push({
    questionId: q.id,
    questionIndex: qIndex,
    selectedIndex: selected,
    correct,
    pointsEarned,
  });
  s.answeredCount = s.answers.length;
  s.updatedAt = new Date().toISOString();

  // Tapos na ba?
  if (s.answers.length >= qs.questions.length) {
    s.status = 'completed';
    s.completedAt = new Date().toISOString();
  }

  res.json({
    correct,
    correctIndex: q.correctIndex,
    pointsEarned,
    score: s.score,
    status: s.status,
    answeredCount: s.answeredCount,
    totalQuestions: qs.questions.length,
  });
});

app.listen(3000, () => console.log('Server running on 3000'));
// WEEK 12: Leaderboard - top 10 scores across all sessions
app.get('/api/v1/leaderboard', (req, res) => {
  const sorted = [...sessions].sort((a, b) => b.score - a.score).slice(0, 10);
  res.json({
    leaderboard: sorted.map((s, index) => ({
      rank: index + 1,
      playerName: s.playerName,
      score: s.score,
      sessionId: s.id,
      questionSetId: s.questionSetId
    }))
  });
});
