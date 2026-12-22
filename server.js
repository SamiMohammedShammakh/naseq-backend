// TaskFlow - Görev ve Proje Yönetim REST API
const express = require('express');
const app = express();
app.use(express.json());

// Logger middleware
app.use((req, res, next) => { console.log(new Date().toISOString(), req.method, req.url); next(); });

let nextId = 3;
let tasks = [
  { id: 1, title: 'API tasarımı', project: 'TaskFlow', priority: 'high', status: 'done' },
  { id: 2, title: 'Test yazımı', project: 'TaskFlow', priority: 'medium', status: 'todo' },
];
const PRIORITY = ['low', 'medium', 'high'];
const STATUS = ['todo', 'in-progress', 'done'];

// Validation middleware
function validate(req, res, next) {
  const { title, priority, status, project } = req.body || {};
  const errors = [];
  if ((req.method === 'POST' || title !== undefined) && (typeof title !== 'string' || !title.trim())) errors.push('title zorunludur');
  if (project !== undefined && typeof project !== 'string') errors.push('project metin olmalı');
  if (priority !== undefined && !PRIORITY.includes(priority)) errors.push('priority: ' + PRIORITY.join(', '));
  if (status !== undefined && !STATUS.includes(status)) errors.push('status: ' + STATUS.join(', '));
  if (errors.length) return res.status(400).json({ errors });
  next();
}
const pick = b => Object.fromEntries(['title', 'project', 'priority', 'status'].filter(k => b[k] !== undefined).map(k => [k, b[k]]));
const find = (req, res, next) => {
  req.task = tasks.find(t => t.id === Number(req.params.id));
  if (!req.task) return res.status(404).json({ error: 'Görev bulunamadı' });
  next();
};

app.get('/api/tasks', (req, res) => {
  const { status, priority, q } = req.query;
  res.json(tasks.filter(t => (!status || t.status === status) && (!priority || t.priority === priority)
    && (!q || t.title.toLowerCase().includes(String(q).toLowerCase()))));
});
app.get('/api/tasks/:id', find, (req, res) => res.json(req.task));
app.post('/api/tasks', validate, (req, res) => {
  const task = { id: nextId++, project: 'Genel', priority: 'medium', status: 'todo', ...pick(req.body) };
  tasks.push(task);
  res.status(201).json(task);
});
app.put('/api/tasks/:id', find, validate, (req, res) => res.json(Object.assign(req.task, pick(req.body || {}))));
app.delete('/api/tasks/:id', find, (req, res) => { tasks = tasks.filter(t => t !== req.task); res.status(204).end(); });

// Rapor
app.get('/api/reports/summary', (req, res) => {
  const count = key => tasks.reduce((a, t) => ({ ...a, [t[key]]: (a[t[key]] || 0) + 1 }), {});
  res.json({ total: tasks.length, byStatus: count('status'), byPriority: count('priority'), byProject: count('project') });
});

app.use((req, res) => res.status(404).json({ error: 'Endpoint bulunamadı' }));
app.use((err, req, res, next) => res.status(err.status || 500).json({ error: 'Geçersiz istek' }));
app.listen(process.env.PORT || 3000, () => console.log('TaskFlow API çalışıyor'));
