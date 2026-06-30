// server/jobs/weeklyDigest.job.js
const cron = require('node-cron');
const mongoose = require('mongoose');
const User = require('../models/User');
const Session = require('../models/Session');
const { sendWeeklyDigestEmail } = require('../services/email.service');

/**
 * Compute digest data for a single user from their last-7-days sessions.
 */
const computeDigest = (sessions) => {
  const sessionsCompleted = sessions.length;

  // Average score (only from sessions with a score)
  const scored = sessions.filter(s => s.overallAverageScore != null);
  const averageScore = scored.length
    ? Number((scored.reduce((acc, s) => acc + s.overallAverageScore, 0) / scored.length).toFixed(1))
    : 'N/A';

  // Best mode (most frequent)
  const modeCounts = {};
  sessions.forEach(s => {
    const m = s.interviewMode || 'Mixed Full Interview';
    modeCounts[m] = (modeCounts[m] || 0) + 1;
  });
  const bestMode = Object.keys(modeCounts).sort((a, b) => modeCounts[b] - modeCounts[a])[0] || '—';

  // Top weak area — find the answer with the lowest average score across all sessions
  let weakestQuestion = null;
  let lowestScore = Infinity;
  sessions.forEach(s => {
    (s.answers || []).forEach(a => {
      if (a.score != null && a.score < lowestScore) {
        lowestScore = a.score;
        weakestQuestion = a.question;
      }
    });
  });

  const focusArea = weakestQuestion
    ? `Focus on improving: "${weakestQuestion.slice(0, 120)}${weakestQuestion.length > 120 ? '…' : ''}"`
    : 'Keep practising consistently to build confidence across all interview categories.';

  return { sessionsCompleted, averageScore, bestMode, focusArea };
};

/**
 * Main weekly digest job.
 * Finds all users who have at least 1 session in the last 7 days,
 * computes per-user digest, and sends the weekly email.
 */
const runWeeklyDigest = async () => {
  console.log('[WeeklyDigest] 🕘 Starting weekly digest job...');

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  try {
    // Find all sessions from last 7 days
    const recentSessions = await Session.find({
      createdAt: { $gte: sevenDaysAgo },
      status: { $in: ['completed', 'ended_early', 'terminated'] }
    }).select('userId interviewMode overallAverageScore answers createdAt').lean();

    if (!recentSessions.length) {
      console.log('[WeeklyDigest] No sessions in last 7 days. Skipping.');
      return;
    }

    // Group sessions by userId
    const sessionsByUser = {};
    recentSessions.forEach(s => {
      const uid = s.userId.toString();
      if (!sessionsByUser[uid]) sessionsByUser[uid] = [];
      sessionsByUser[uid].push(s);
    });

    const userIds = Object.keys(sessionsByUser);
    console.log(`[WeeklyDigest] Found ${userIds.length} active user(s) this week.`);

    let successCount = 0;
    let failCount    = 0;

    for (const userId of userIds) {
      try {
        const user = await User.findById(userId).select('name email').lean();
        if (!user || !user.email) continue;

        const digestData = computeDigest(sessionsByUser[userId]);
        // sendWeeklyDigestEmail is already fire-and-forget (no await)
        sendWeeklyDigestEmail(user, digestData);
        successCount++;
      } catch (err) {
        console.error(`[WeeklyDigest] ❌ Failed for userId ${userId}:`, err.message);
        failCount++;
      }
    }

    console.log(`[WeeklyDigest] ✅ Done. Sent to ${successCount} user(s). Failed: ${failCount}`);
  } catch (err) {
    console.error('[WeeklyDigest] ❌ Job error:', err.message);
  }
};

/**
 * Register the cron schedule.
 * Call this once from server/index.js on startup.
 */
const registerWeeklyDigestJob = () => {
  // Every Monday at 09:00 AM server time
  cron.schedule('0 9 * * 1', () => {
    runWeeklyDigest();
  }, {
    timezone: 'UTC'
  });
  console.log('[WeeklyDigest] 📅 Weekly digest cron job registered (Mon 09:00 UTC).');
};

module.exports = { registerWeeklyDigestJob, runWeeklyDigest };
