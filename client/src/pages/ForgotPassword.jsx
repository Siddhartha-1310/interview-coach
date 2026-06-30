import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../services/api';

// ─── tiny inline styles reusing the app's CSS variables ─────────────
const styles = {
  otpInput: {
    textAlign: 'center',
    fontSize: '1.8rem',
    fontWeight: '700',
    letterSpacing: '0.4em',
    fontFamily: 'monospace',
  },
  successBox: {
    background: 'rgba(16, 185, 129, 0.12)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    borderRadius: '8px',
    padding: '12px 16px',
    color: '#10b981',
    fontSize: '0.9rem',
    textAlign: 'center',
    marginBottom: '16px',
  },
  infoBox: {
    background: 'rgba(59, 130, 246, 0.1)',
    border: '1px solid rgba(59, 130, 246, 0.25)',
    borderRadius: '8px',
    padding: '12px 16px',
    color: '#93c5fd',
    fontSize: '0.85rem',
    textAlign: 'center',
    marginBottom: '20px',
    lineHeight: '1.5',
  },
  backLink: {
    display: 'block',
    textAlign: 'center',
    marginTop: '20px',
    color: '#94a3b8',
    fontSize: '0.875rem',
    textDecoration: 'none',
    cursor: 'pointer',
    background: 'none',
    border: 'none',
    width: '100%',
  },
  resendBtn: {
    background: 'none',
    border: 'none',
    color: '#3b82f6',
    fontSize: '0.85rem',
    cursor: 'pointer',
    textDecoration: 'underline',
    padding: '0',
    marginTop: '8px',
    display: 'block',
    width: '100%',
    textAlign: 'center',
  },
};

// ────────────────────────────────────────────────────────────────────
// STEP 1 — Request OTP
// ────────────────────────────────────────────────────────────────────
const RequestOtpStep = ({ onOtpSent }) => {
  const [email, setEmail]     = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;

    setLoading(true);
    setError('');

    try {
      await api.post('/auth/forgot-password', { email: email.trim() });
      // Always move to step 2 — backend never leaks if email exists
      onOtpSent(email.trim());
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <h1>Forgot Password</h1>
      <p className="subtitle">We'll send a 6-digit code to your email</p>

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label>Email Address</label>
          <input
            id="fp-email"
            type="email"
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </div>

        {error && <div className="error-msg">{error}</div>}

        <button
          id="fp-send-btn"
          type="submit"
          className="btn-primary"
          disabled={loading}
        >
          {loading ? 'Sending…' : 'Send OTP'}
        </button>
      </form>

      <Link to="/" className="switch-link">
        ← Back to <span>Sign In</span>
      </Link>
    </>
  );
};

// ────────────────────────────────────────────────────────────────────
// STEP 2 — Enter OTP + New Password
// ────────────────────────────────────────────────────────────────────
const ResetPasswordStep = ({ email, onSuccess, onResend }) => {
  const [otp, setOtp]                   = useState('');
  const [newPassword, setNewPassword]   = useState('');
  const [confirmPw, setConfirmPw]       = useState('');
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState('');

  const handleOtpChange = (e) => {
    // Allow only digits, max 6
    const val = e.target.value.replace(/\D/g, '').slice(0, 6);
    setOtp(val);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (otp.length !== 6) {
      setError('Please enter the full 6-digit code.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPw) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await api.post('/auth/reset-password', { email, otp, newPassword });
      onSuccess();
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid or expired OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <h1>Enter Reset Code</h1>
      <p className="subtitle">Check your inbox for the 6-digit code</p>

      <div style={styles.infoBox}>
        📧 A code was sent to <strong>{email}</strong><br/>
        It expires in <strong>15 minutes</strong>.
      </div>

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label>6-Digit Code</label>
          <input
            id="fp-otp"
            type="text"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            value={otp}
            onChange={handleOtpChange}
            placeholder="123456"
            style={styles.otpInput}
          />
        </div>

        <div className="form-group">
          <label>New Password</label>
          <input
            id="fp-new-password"
            type="password"
            required
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Min. 6 characters"
          />
        </div>

        <div className="form-group">
          <label>Confirm New Password</label>
          <input
            id="fp-confirm-password"
            type="password"
            required
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            placeholder="Repeat your new password"
          />
        </div>

        {error && <div className="error-msg">{error}</div>}

        <button
          id="fp-reset-btn"
          type="submit"
          className="btn-primary"
          disabled={loading}
        >
          {loading ? 'Resetting…' : 'Reset Password'}
        </button>
      </form>

      <button style={styles.resendBtn} onClick={onResend} type="button">
        Didn't receive a code? Resend
      </button>

      <Link to="/" className="switch-link">
        ← Back to <span>Sign In</span>
      </Link>
    </>
  );
};

// ────────────────────────────────────────────────────────────────────
// STEP 3 — Success
// ────────────────────────────────────────────────────────────────────
const SuccessStep = ({ onGoToLogin }) => (
  <>
    <h1>All Done! 🎉</h1>
    <p className="subtitle">Your password has been reset</p>
    <div style={{ ...styles.successBox, marginTop: '24px', padding: '20px', fontSize: '0.95rem' }}>
      ✅ Password reset successfully.<br />
      You can now sign in with your new password.
    </div>
    <button
      id="fp-go-login-btn"
      className="btn-primary"
      onClick={onGoToLogin}
    >
      Go to Sign In
    </button>
  </>
);

// ────────────────────────────────────────────────────────────────────
// ROOT COMPONENT — orchestrates the three steps
// ────────────────────────────────────────────────────────────────────
const ForgotPassword = () => {
  const navigate = useNavigate();
  const [step, setStep]   = useState('request'); // 'request' | 'reset' | 'success'
  const [email, setEmail] = useState('');

  const handleOtpSent = (submittedEmail) => {
    setEmail(submittedEmail);
    setStep('reset');
  };

  const handleSuccess = () => setStep('success');

  const handleResend = () => setStep('request');

  return (
    <div className="container">
      <div className="glass-panel">
        {step === 'request' && (
          <RequestOtpStep onOtpSent={handleOtpSent} />
        )}
        {step === 'reset' && (
          <ResetPasswordStep
            email={email}
            onSuccess={handleSuccess}
            onResend={handleResend}
          />
        )}
        {step === 'success' && (
          <SuccessStep onGoToLogin={() => navigate('/')} />
        )}
      </div>
    </div>
  );
};

export default ForgotPassword;
