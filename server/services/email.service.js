// server/services/email.service.js
//
// ══════════════════════════════════════════════════════════════════════
//  PROVIDER SWITCHING
//  ─────────────────────────────────────────────────────────────────────
//  Set EMAIL_PROVIDER in your .env to switch between providers.
//
//  ┌─────────────────────────────────────────────────────────────────┐
//  │  DEV  (send to any address, no custom domain required)          │
//  │  EMAIL_PROVIDER=gmail                                           │
//  │  GMAIL_USER=yourgmail@gmail.com                                 │
//  │  GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx   ← Gmail App Password  │
//  │  EMAIL_FROM=AI Interview Coach <yourgmail@gmail.com>            │
//  ├─────────────────────────────────────────────────────────────────┤
//  │  PROD  (after custom domain verified on Resend)                 │
//  │  EMAIL_PROVIDER=resend                                          │
//  │  RESEND_API_KEY=re_xxxxxxxxxxxx                                 │
//  │  EMAIL_FROM=AI Interview Coach <noreply@yourdomain.com>         │
//  └─────────────────────────────────────────────────────────────────┘
//
//  To switch from Gmail → Resend later:
//    1. Buy a domain and verify it on resend.com
//    2. Change EMAIL_PROVIDER=resend
//    3. Change EMAIL_FROM to your domain sender
//    4. Set RESEND_API_KEY
//    ✅  Zero controller changes needed.
//
// ══════════════════════════════════════════════════════════════════════

const nodemailer = require('nodemailer');

// ─────────────────────────────────────────────
// PROVIDER CONFIG
// ─────────────────────────────────────────────
// NOTE: Read env vars lazily (inside functions) rather than at require() time.
// This avoids the problem where the module is loaded before dotenv has run,
// or before nodemon has fully restarted with the new .env values.
const getProvider      = () => (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
const getFrontendUrl   = () => process.env.FRONTEND_URL || 'http://localhost:3000';

/**
 * Build the correct Nodemailer transporter based on EMAIL_PROVIDER.
 * Called lazily on first send — guarantees env vars are fully loaded.
 * Returns null (with a clear console error) if misconfigured.
 */
const buildTransporter = () => {
  const provider = getProvider();

  // ── Diagnostic boot log ───────────────────────────────────────────
  // Always printed on first send so you can confirm what the service sees.
  console.log(
    `[Email] 🔍 Config check — EMAIL_PROVIDER="${process.env.EMAIL_PROVIDER || '(not set)'}"` +
    (provider === 'gmail'
      ? ` | GMAIL_USER="${process.env.GMAIL_USER || '(not set)'}"` +
        ` | GMAIL_APP_PASSWORD=${process.env.GMAIL_APP_PASSWORD ? '(set ✓)' : '(NOT SET ✗)'}`
      : provider === 'resend'
      ? ` | RESEND_API_KEY=${process.env.RESEND_API_KEY ? '(set ✓)' : '(NOT SET ✗)'}`
      : '')
  );

  if (provider === 'gmail') {
    // ── Gmail SMTP ────────────────────────────────────────────────────
    // GMAIL_APP_PASSWORD is NOT your regular Gmail password.
    // How to create one:
    //   1. Enable 2-Step Verification on your Google Account
    //      → https://myaccount.google.com/security
    //   2. Go to: Google Account → Security → 2-Step Verification
    //      → App passwords (at the bottom)
    //   3. Select app: "Mail", device: "Other (custom name)"
    //   4. Copy the 16-char code → paste as GMAIL_APP_PASSWORD
    // ─────────────────────────────────────────────────────────────────
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      console.error(
        '[Email] ❌ Gmail provider selected but GMAIL_USER or GMAIL_APP_PASSWORD is not set in .env.\n' +
        '         Emails will be skipped until both values are provided.'
      );
      return null;
    }
    return nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,          // STARTTLS — works on all networks
      secure: false,      // false = upgrade to TLS via STARTTLS after connect
      requireTLS: true,   // reject if server doesn't offer STARTTLS
      family: 4,          // force IPv4 — Render blocks outbound IPv6 (ENETUNREACH)
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD
      },
      tls: {
        // Node.js's bundled CA store sometimes doesn't include Google's
        // intermediate cert. The connection is still fully encrypted —
        // rejectUnauthorized only skips the chain verification step.
        rejectUnauthorized: false
      }
    });
  }

  if (provider === 'resend') {
    // ── Resend SMTP (future production use) ──────────────────────────
    // Resend sandbox sender (onboarding@resend.dev) can only deliver
    // to the address you signed up with on resend.com.
    // To send to anyone: verify a custom domain at resend.com/domains.
    // ─────────────────────────────────────────────────────────────────
    if (!process.env.RESEND_API_KEY) {
      console.error(
        '[Email] ❌ Resend provider selected but RESEND_API_KEY is not set in .env.\n' +
        '         Emails will be skipped until the key is provided.'
      );
      return null;
    }
    const fromAddr = process.env.EMAIL_FROM || '';
    if (fromAddr.includes('@resend.dev')) {
      console.warn(
        '[Email] ⚠️  Resend sandbox sender detected (onboarding@resend.dev). ' +
        'Emails only deliver to your own resend.com account email. ' +
        'Verify a custom domain at resend.com/domains to send to anyone.'
      );
    }
    return nodemailer.createTransport({
      host: 'smtp.resend.com',
      port: 465,
      secure: true,
      auth: {
        user: 'resend',
        pass: process.env.RESEND_API_KEY
      },
      tls: { rejectUnauthorized: false }
    });
  }

  // Misconfigured — provider is empty or an unknown value
  console.error(
    "[Email] ❌ EMAIL_PROVIDER must be 'gmail' or 'resend'.\n" +
    `         Current value in process.env: "${process.env.EMAIL_PROVIDER || '(not set)'}".\n` +
    '         Check your .env file and restart the server.'
  );
  return null;
};

// ── Lazy transporter cache ────────────────────────────────────────────
// Built on first sendEmail() call, not at require() time.
// This guarantees dotenv has already run and all env vars are available.
let _transporter   = undefined;   // undefined = not yet built; null = built but failed
const getTransporter = () => {
  if (_transporter === undefined) {
    _transporter = buildTransporter(); // null on misconfiguration, object on success
  }
  return _transporter;
};

/**
 * Derive the "from" address (read lazily each call).
 * - EMAIL_FROM in .env is used if set.
 * - Gmail fallback: wraps GMAIL_USER in a display name.
 * - Resend fallback: Resend sandbox sender.
 */
const resolveFrom = () => {
  if (process.env.EMAIL_FROM) return process.env.EMAIL_FROM;
  if (getProvider() === 'gmail' && process.env.GMAIL_USER) {
    return `AI Interview Coach <${process.env.GMAIL_USER}>`;
  }
  return 'AI Interview Coach <onboarding@resend.dev>';
};

// ─────────────────────────────────────────────
// TEMPLATE UTILITIES
// ─────────────────────────────────────────────
const wrapTemplate = (content, previewText = '') => {
  const frontendUrl = getFrontendUrl();
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AI Interview Coach</title>
</head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:'Segoe UI',Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;color:#f4f6fb;font-size:1px;">${previewText}</div>
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:32px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.07);">
          <!-- HEADER -->
          <tr>
            <td style="background:linear-gradient(135deg,#1e3a5f 0%,#2563eb 100%);padding:28px 40px;text-align:center;">
              <div style="font-size:22px;font-weight:700;color:#ffffff;letter-spacing:0.5px;">🎯 AI Interview Coach</div>
              <div style="font-size:13px;color:#93c5fd;margin-top:4px;">Your personal interview preparation partner</div>
            </td>
          </tr>
          <!-- CONTENT -->
          <tr>
            <td style="padding:36px 40px 28px 40px;color:#1e293b;font-size:15px;line-height:1.7;">
              ${content}
            </td>
          </tr>
          <!-- FOOTER -->
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="margin:0;font-size:12px;color:#94a3b8;">
                AI Interview Coach &nbsp;|&nbsp; You received this because you have an account with us.<br/>
                <a href="${frontendUrl}" style="color:#3b82f6;text-decoration:none;">Visit Platform</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const ctaButton = (text, href) =>
  `<div style="text-align:center;margin:28px 0;">
    <a href="${href}" style="display:inline-block;background:#3b82f6;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 28px;border-radius:8px;letter-spacing:0.3px;">${text}</a>
  </div>`;

const divider = () =>
  `<hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />`;

const statRow = (label, value) =>
  `<tr>
    <td style="padding:8px 0;color:#64748b;font-size:14px;">${label}</td>
    <td style="padding:8px 0;color:#1e293b;font-weight:600;font-size:14px;text-align:right;">${value}</td>
  </tr>`;

// ─────────────────────────────────────────────
// CORE sendEmail HELPER
// ─────────────────────────────────────────────
/**
 * Send an email using the currently configured provider.
 *
 * @param {Object} opts
 * @param {string|string[]} opts.to      - Recipient(s)
 * @param {string}          opts.subject - Email subject
 * @param {string}          opts.html    - HTML body
 * @param {string}         [opts.text]  - Plain-text fallback (optional)
 */
const sendEmail = async ({ to, subject, html, text }) => {
  const transporter = getTransporter();   // lazy — builds on first call
  if (!transporter) {
    // Error was already logged by buildTransporter() / getTransporter()
    return;
  }

  const provider   = getProvider();
  const from       = resolveFrom();
  const recipients = Array.isArray(to) ? to.join(', ') : to;

  try {
    await transporter.sendMail({ from, to: recipients, subject, html, ...(text ? { text } : {}) });
    console.log(`[Email] ✅ Sent "${subject}" → ${recipients}  (provider: ${provider})`);
  } catch (err) {
    // Never throw — email failure must NOT crash the server
    console.error(`[Email] ❌ Failed "${subject}" → ${recipients}  (provider: ${provider}):`, err.message);
  }
};

// ─────────────────────────────────────────────
// A. WELCOME EMAIL
// ─────────────────────────────────────────────
const sendWelcomeEmail = (user) => {
  const subject    = 'Welcome to AI Interview Coach';
  const url        = getFrontendUrl();
  const content = `
    <h2 style="margin:0 0 8px 0;color:#1e293b;font-size:22px;">Welcome aboard, ${user.name}! 👋</h2>
    <p style="color:#64748b;margin:0 0 20px 0;">We're thrilled to have you join <strong>AI Interview Coach</strong>.</p>
    ${divider()}
    <p>Here's what you can do with your new account:</p>
    <ul style="padding-left:20px;color:#334155;line-height:1.9;">
      <li>🎤 Practice real-time AI-powered mock interviews</li>
      <li>💻 Tackle coding challenges with instant feedback</li>
      <li>📊 Track your progress with detailed session reports</li>
      <li>🔍 Get personalised coaching based on your resume</li>
    </ul>
    ${divider()}
    <p style="color:#64748b;font-size:14px;">Ready to land your dream job? Let's start practising.</p>
    ${ctaButton('Start Your First Interview', `${url}/dashboard`)}
  `;
  // Fire-and-forget
  sendEmail({ to: user.email, subject, html: wrapTemplate(content, 'Your AI interview journey starts now!') });
};

// ─────────────────────────────────────────────
// B. SESSION COMPLETE EMAIL
// ─────────────────────────────────────────────
const sendSessionCompleteEmail = (user, session) => {
  const subject    = 'Your Interview Session Report';
  const url        = getFrontendUrl();
  const sessionUrl = `${url}/dashboard/session/${session._id}`;

  const overallScore = session.overallAverageScore ?? 'N/A';
  const commScore    = session.overallCommunicationScore ?? 'N/A';
  const techScore    = session.overallTechnicalScore ?? 'N/A';

  const scoredAnswers = (session.answers || []).filter(a => a.score);
  const topStrength   = scoredAnswers.length
    ? [...scoredAnswers].sort((a, b) => (b.score || 0) - (a.score || 0))[0]?.question || '—'
    : '—';
  const topWeakness   = scoredAnswers.length
    ? [...scoredAnswers].sort((a, b) => (a.score || 0) - (b.score || 0))[0]?.question || '—'
    : '—';

  const content = `
    <h2 style="margin:0 0 8px 0;color:#1e293b;font-size:20px;">Interview Session Report</h2>
    <p style="color:#64748b;margin:0 0 20px 0;">Great work completing your session, ${user.name}! Here's your summary.</p>
    ${divider()}
    <table width="100%" cellpadding="0" cellspacing="0">
      ${statRow('Mode', session.interviewMode || '—')}
      ${statRow('Difficulty', session.difficulty || '—')}
      ${statRow('Style', session.interviewStyle || '—')}
      ${statRow('Job Role', session.jobRole || '—')}
    </table>
    ${divider()}
    <p style="margin:0 0 12px 0;font-weight:600;color:#1e293b;">📈 Your Scores</p>
    <table width="100%" cellpadding="0" cellspacing="0">
      ${statRow('Overall Score', `${overallScore} / 10`)}
      ${statRow('Communication Score', `${commScore} / 10`)}
      ${statRow('Technical Score', `${techScore} / 10`)}
    </table>
    ${divider()}
    <p style="margin:0 0 12px 0;font-weight:600;color:#1e293b;">💡 Key Insights</p>
    <p style="margin:0 0 8px 0;font-size:14px;"><span style="color:#16a34a;font-weight:600;">✅ Top Strength:</span> ${topStrength}</p>
    <p style="margin:0;font-size:14px;"><span style="color:#dc2626;font-weight:600;">⚠️ Area to Improve:</span> ${topWeakness}</p>
    ${divider()}
    <p style="color:#64748b;font-size:14px;">View the full breakdown including per-question feedback and improvement tips.</p>
    ${ctaButton('View Full Report', sessionUrl)}
  `;
  sendEmail({ to: user.email, subject, html: wrapTemplate(content, `Your score: ${overallScore}/10`) });
};

// ─────────────────────────────────────────────
// C. CODING RESULT EMAIL
// ─────────────────────────────────────────────
const sendCodingResultEmail = (user, session, answer) => {
  const subject    = 'Your Coding Submission Results';
  const url        = getFrontendUrl();
  const sessionUrl = `${url}/dashboard/session/${session._id}`;
  const review      = answer.codeReview || {};
  const codeScore   = answer.score ?? review.codeScore ?? 'N/A';
  const passedSample = review.passedSampleTests ?? '?';
  const totalSample  = review.totalSampleTests  ?? '?';
  const passedHidden = review.passedHiddenTests ?? answer.hiddenTestSummary?.passed ?? '?';
  const totalHidden  = review.totalHiddenTests  ?? answer.hiddenTestSummary?.total  ?? '?';
  const problemTitle    = answer.question || 'Coding Problem';
  const feedbackSummary = review.codeFeedback || review.overallFeedback || 'See the full review for detailed feedback.';
  const codeLines = (answer.code || '').split('\n').slice(0, 20).join('\n');
  const codeBlock = codeLines ? `
    <p style="margin:16px 0 8px 0;font-weight:600;color:#1e293b;">📋 Your Code (first 20 lines)</p>
    <pre style="background:#1e293b;color:#e2e8f0;padding:16px;border-radius:8px;font-size:12px;overflow-x:auto;white-space:pre-wrap;word-break:break-word;">${codeLines.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>
  ` : '';

  const content = `
    <h2 style="margin:0 0 8px 0;color:#1e293b;font-size:20px;">Coding Submission Results</h2>
    <p style="color:#64748b;margin:0 0 20px 0;">Here are the results for your recent coding submission, ${user.name}.</p>
    ${divider()}
    <p style="margin:0 0 12px 0;font-weight:600;color:#1e293b;">🧩 ${problemTitle}</p>
    <table width="100%" cellpadding="0" cellspacing="0">
      ${statRow('Sample Tests Passed', `${passedSample} / ${totalSample}`)}
      ${statRow('Hidden Tests Passed', `${passedHidden} / ${totalHidden}`)}
      ${statRow('Code Score', `${codeScore} / 10`)}
    </table>
    ${divider()}
    <p style="margin:0 0 8px 0;font-weight:600;color:#1e293b;">🤖 Alex's Feedback</p>
    <p style="font-size:14px;color:#334155;background:#f8fafc;padding:14px;border-radius:8px;border-left:3px solid #3b82f6;margin:0;">${feedbackSummary}</p>
    ${codeBlock}
    ${divider()}
    ${ctaButton('See Full Review', sessionUrl)}
  `;
  sendEmail({ to: user.email, subject, html: wrapTemplate(content, `Code score: ${codeScore}/10`) });
};

// ─────────────────────────────────────────────
// D. PASSWORD RESET EMAIL
// ─────────────────────────────────────────────
const sendPasswordResetEmail = (user, resetToken) => {
  const subject  = 'Reset Your Password';
  const url      = getFrontendUrl();
  const resetUrl = `${url}/reset-password?token=${resetToken}`;
  const content  = `
    <h2 style="margin:0 0 8px 0;color:#1e293b;font-size:20px;">Reset Your Password 🔐</h2>
    <p style="color:#64748b;margin:0 0 20px 0;">Hi ${user.name}, we received a request to reset your password.</p>
    ${divider()}
    <p>Click the button below to choose a new password. This link is valid for <strong>1 hour</strong>.</p>
    ${ctaButton('Reset My Password', resetUrl)}
    ${divider()}
    <p style="font-size:13px;color:#64748b;">
      🔒 <strong>Security Note:</strong> If you did not request a password reset, you can safely ignore this email.
      Your password will remain unchanged. Do not share this link with anyone.
    </p>
    <p style="font-size:13px;color:#94a3b8;">
      If the button doesn't work, copy and paste this URL into your browser:<br/>
      <a href="${resetUrl}" style="color:#3b82f6;word-break:break-all;">${resetUrl}</a>
    </p>
  `;
  sendEmail({ to: user.email, subject, html: wrapTemplate(content, 'Reset your AI Interview Coach password') });
};

// ─────────────────────────────────────────────
// D2. PASSWORD RESET — OTP EMAIL
// ─────────────────────────────────────────────
/**
 * Sends a 6-digit OTP to the user for password reset.
 * OTP expires in 15 minutes. Never logged in plain text here.
 */
const sendPasswordResetOtpEmail = (user, otp) => {
  const subject = 'Your AI Interview Coach password reset code';
  const displayName = user.name || user.email;

  const content = `
    <h2 style="margin:0 0 8px 0;color:#1e293b;font-size:20px;">Password Reset Code 🔑</h2>
    <p style="color:#64748b;margin:0 0 24px 0;">Hi ${displayName}, here is your one-time password reset code.</p>
    ${divider()}

    <p style="margin:0 0 12px 0;font-size:14px;color:#475569;text-align:center;">
      Enter this code on the reset password page:
    </p>

    <!-- OTP display block -->
    <div style="text-align:center;margin:20px 0 28px 0;">
      <span style="
        display:inline-block;
        font-size:40px;
        font-weight:800;
        letter-spacing:12px;
        color:#1e293b;
        background:#f1f5f9;
        border:2px dashed #cbd5e1;
        border-radius:12px;
        padding:16px 28px;
        font-family:monospace;
      ">${otp}</span>
    </div>

    <p style="text-align:center;font-size:13px;color:#ef4444;margin:0 0 8px 0;">
      ⏱️ This code will expire in <strong>15 minutes</strong>.
    </p>
    ${divider()}
    <p style="font-size:13px;color:#64748b;">
      🔒 <strong>Security Note:</strong> If you did not request a password reset,
      you can safely ignore this email. Your password will remain unchanged.
      Never share this code with anyone.
    </p>
  `;
  sendEmail({
    to: user.email,
    subject,
    html: wrapTemplate(content, `Your reset code: ${otp} — expires in 15 minutes`)
  });
};

// ─────────────────────────────────────────────
// E. WEEKLY DIGEST EMAIL
// ─────────────────────────────────────────────
const sendWeeklyDigestEmail = (user, digestData) => {
  const subject = 'Your Weekly Interview Practice Summary';
  const {
    sessionsCompleted = 0,
    averageScore      = 'N/A',
    bestMode          = '—',
    focusArea         = 'Keep practising consistently to build confidence.'
  } = digestData;

  const content = `
    <h2 style="margin:0 0 8px 0;color:#1e293b;font-size:20px;">Your Weekly Summary 📅</h2>
    <p style="color:#64748b;margin:0 0 20px 0;">Here's how your interview practice went this week, ${user.name}.</p>
    ${divider()}
    <table width="100%" cellpadding="0" cellspacing="0">
      ${statRow('Sessions Completed', sessionsCompleted)}
      ${statRow('Average Score', averageScore !== 'N/A' ? `${averageScore} / 10` : 'N/A')}
      ${statRow('Best Mode', bestMode)}
    </table>
    ${divider()}
    <p style="margin:0 0 8px 0;font-weight:600;color:#1e293b;">🎯 This Week's Focus Recommendation</p>
    <p style="font-size:14px;color:#334155;background:#f0f9ff;padding:14px;border-radius:8px;border-left:3px solid #0ea5e9;margin:0;">${focusArea}</p>
    ${divider()}
    <p style="color:#64748b;font-size:14px;">Keep the momentum going — consistent practice is the key to landing your dream role.</p>
    ${ctaButton('Practice Now', `${getFrontendUrl()}/dashboard`)}
  `;
  sendEmail({ to: user.email, subject, html: wrapTemplate(content, `You completed ${sessionsCompleted} sessions this week`) });
};

// ─────────────────────────────────────────────
// F. TERMINATION EMAIL
// ─────────────────────────────────────────────
const sendTerminationEmail = (user, session) => {
  const subject     = 'Interview Session Terminated';
  const violations  = session.tabSwitchWarnings || session.violationCount || 0;
  const sessionDate = session.createdAt
    ? new Date(session.createdAt).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
    : 'Recent session';

  const content = `
    <h2 style="margin:0 0 8px 0;color:#dc2626;font-size:20px;">Session Terminated ⛔</h2>
    <p style="color:#64748b;margin:0 0 20px 0;">Hi ${user.name}, your interview session was terminated due to a policy violation.</p>
    ${divider()}
    <table width="100%" cellpadding="0" cellspacing="0">
      ${statRow('Reason', 'Too many tab switches detected')}
      ${statRow('Violations Recorded', violations)}
      ${statRow('Session Date', sessionDate)}
    </table>
    ${divider()}
    <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:16px;margin:0 0 20px 0;">
      <p style="margin:0;font-size:14px;color:#991b1b;font-weight:600;">📋 Integrity Policy Reminder</p>
      <p style="margin:8px 0 0 0;font-size:13px;color:#7f1d1d;line-height:1.6;">
        Our platform monitors for tab switches to maintain assessment integrity.
        Please complete sessions in a distraction-free environment.
      </p>
    </div>
    <p style="color:#64748b;font-size:14px;">You can start a new session whenever you're ready.</p>
    ${ctaButton('Start a New Interview', `${getFrontendUrl()}/dashboard`)}
  `;
  sendEmail({ to: user.email, subject, html: wrapTemplate(content, 'Your session was ended due to tab-switch violations') });
};

// ─────────────────────────────────────────────
// EXPORTS
// ─────────────────────────────────────────────
module.exports = {
  sendEmail,
  sendWelcomeEmail,
  sendSessionCompleteEmail,
  sendCodingResultEmail,
  sendPasswordResetEmail,
  sendPasswordResetOtpEmail,
  sendWeeklyDigestEmail,
  sendTerminationEmail
};
