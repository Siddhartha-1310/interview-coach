// server/index.js
const express = require('express');
const cors = require('cors');
require('dotenv').config();
const connectDB = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const resumeRoutes = require('./routes/resume.routes');
const { registerWeeklyDigestJob } = require('./jobs/weeklyDigest.job');

const app = express();
const PORT = process.env.PORT || 5000;

// CORS — allow local dev + all Vercel deployments (production + previews) + FRONTEND_URL override
const VERCEL_PATTERN = /^https:\/\/[\w-]+-[\w-]+-[\w-]+\.vercel\.app$/;  // preview URLs
const VERCEL_PROD    = 'https://interview-coach-rust.vercel.app';

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, Postman)
    if (!origin) return callback(null, true);

    const allowed =
      origin === VERCEL_PROD                          ||  // production frontend
      VERCEL_PATTERN.test(origin)                     ||  // any Vercel preview URL
      origin === process.env.FRONTEND_URL             ||  // custom override via env
      origin === 'http://localhost:5173'              ||  // Vite dev server
      origin === 'http://localhost:3000';                 // CRA / other dev server

    if (allowed) return callback(null, true);

    console.warn(`[CORS] Blocked origin: ${origin}`);
    callback(new Error(`CORS policy: origin ${origin} not allowed`));
  },
  credentials: true
}));
app.use(express.json());

// Custom Logger Middleware
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.url}`);
  next();
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/resume', resumeRoutes);
app.use('/api/interview', require('./routes/interview.routes'));
app.use('/api/voice', require('./routes/voice.routes'));

// Health Check Route
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date()
  });
});

// Connect to MongoDB
connectDB();

// Start the server
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  // Register background jobs
  registerWeeklyDigestJob();
});

