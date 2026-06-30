import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';

const Login = () => {
  const [email, setEmail]     = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]     = useState('');
  const navigate = useNavigate();
  const { login } = useAuth();

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/auth/login', { email, password });
      login(res.data.token);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Login failed');
    }
  };

  return (
    <div className="container">
      <div className="glass-panel">
        <h1>Welcome Back</h1>
        <p className="subtitle">Sign in to your AI Coach account</p>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Email Address</label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Password</label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {/* ── Forgot password link ── */}
            <Link
              to="/forgot-password"
              id="forgot-password-link"
              style={{
                display: 'block',
                textAlign: 'right',
                marginTop: '6px',
                fontSize: '0.8rem',
                color: '#3b82f6',
                textDecoration: 'none',
              }}
            >
              Forgot password?
            </Link>
          </div>
          {error && <div className="error-msg">{error}</div>}
          <button id="login-submit-btn" type="submit" className="btn-primary">Sign In</button>
        </form>
        <Link to="/register" className="switch-link">
          Don't have an account? <span>Sign up</span>
        </Link>
      </div>
    </div>
  );
};

export default Login;
