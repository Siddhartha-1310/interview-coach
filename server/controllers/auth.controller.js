// server/controllers/auth.controller.js
const User   = require('../models/User');
const bcrypt = require('bcryptjs');
const jwt    = require('jsonwebtoken');
const {
  sendWelcomeEmail,
  sendPasswordResetOtpEmail
} = require('../services/email.service');

// ─────────────────────────────────────────────
// REGISTER
// ─────────────────────────────────────────────
const register = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Please provide name, email, and password' });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists with this email' });
    }

    const salt           = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = new User({
      name,
      email: email.toLowerCase(),
      password: hashedPassword
    });

    await newUser.save();

    // Fire-and-forget welcome email — must NOT block the response
    sendWelcomeEmail(newUser);

    res.status(201).json({ message: 'User registered successfully' });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ message: 'Server error during registration' });
  }
};

// ─────────────────────────────────────────────
// LOGIN
// ─────────────────────────────────────────────
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Please provide email and password' });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const payload = { userId: user._id, email: user.email };
    const token   = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1d' });

    res.status(200).json({ message: 'Login successful', token });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error during login' });
  }
};

// ─────────────────────────────────────────────
// FORGOT PASSWORD (OTP)  →  POST /api/auth/forgot-password
// ─────────────────────────────────────────────
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ message: 'Please provide an email address' });
    }

    const GENERIC_MSG = 'If this email exists, an OTP has been sent to it.';

    const user = await User.findOne({ email: email.toLowerCase() });
    // Always respond generically — never leak whether an email exists
    if (!user) {
      return res.status(200).json({ message: GENERIC_MSG });
    }

    // Generate 6-digit numeric OTP
    const otp = String(Math.floor(100000 + Math.random() * 900000));

    user.resetOtp        = otp;
    user.resetOtpExpires = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes
    await user.save();

    // Fire-and-forget — email failure must NOT crash this request
    sendPasswordResetOtpEmail(user, otp);

    return res.status(200).json({ message: GENERIC_MSG });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ message: 'Server error. Please try again.' });
  }
};

// ─────────────────────────────────────────────
// RESET PASSWORD (OTP)  →  POST /api/auth/reset-password
// ─────────────────────────────────────────────
const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;

    if (!email || !otp || !newPassword) {
      return res.status(400).json({ message: 'Email, OTP, and new password are required.' });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(400).json({ message: 'Invalid email or OTP.' });
    }

    // Validate OTP
    const otpValid   = user.resetOtp === String(otp);
    const otpFresh   = user.resetOtpExpires && user.resetOtpExpires > new Date();

    if (!otpValid || !otpFresh) {
      return res.status(400).json({ message: 'Invalid or expired OTP.' });
    }

    // Hash and set new password
    const salt      = await bcrypt.genSalt(10);
    user.password   = await bcrypt.hash(newPassword, salt);

    // Clear OTP fields
    user.resetOtp        = null;
    user.resetOtpExpires = null;
    await user.save();

    return res.status(200).json({
      message: 'Password reset successfully. You can now log in with your new password.'
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: 'Server error. Please try again.' });
  }
};

module.exports = {
  register,
  login,
  forgotPassword,
  resetPassword
};
