const express = require('express');
const router = express.Router();
const interviewController = require('../controllers/interview.controller');
const authMiddleware = require('../middlewares/authMiddleware');

const { withGroq, listModels, checkModel } = require('../services/groqSession');
router.post('/models', authMiddleware, withGroq('list'), listModels);
router.post('/check-model', authMiddleware, withGroq('chat'), checkModel);

// @route   POST /api/interview/generate-questions
router.post('/generate-questions', authMiddleware, interviewController.generateQuestions);

// @route   POST /api/interview/start-session
router.post('/start-session', authMiddleware, withGroq('chat'), interviewController.startSession);

// @route   POST /api/interview/process-turn
router.post('/process-turn', authMiddleware, withGroq('chat'), interviewController.processTurn);

// @route   POST /api/interview/run-code
router.post('/run-code', authMiddleware, interviewController.runCode);

// @route   POST /api/interview/submit-code
router.post('/submit-code', authMiddleware, withGroq('chat'), interviewController.submitCode);

// @route   POST /api/interview/submit-answer (deprecated)
router.post('/submit-answer', authMiddleware, interviewController.submitAnswer);

// @route   POST /api/interview/monitor-event
router.post('/monitor-event', authMiddleware, interviewController.recordMonitorEvent);

// @route   POST /api/interview/terminate
router.post('/terminate', authMiddleware, interviewController.terminateSession);

// @route   POST /api/interview/finish
router.post('/finish', authMiddleware, interviewController.finishSession);

// @route   GET /api/interview/sessions
router.get('/sessions', authMiddleware, interviewController.getSessions);

// @route   GET /api/interview/sessions/:id
router.get('/sessions/:id', authMiddleware, interviewController.getSession);

// @route   GET /api/interview/summary/all
router.get('/summary/all', authMiddleware, withGroq('chat'), interviewController.generateSummary);

module.exports = router;
