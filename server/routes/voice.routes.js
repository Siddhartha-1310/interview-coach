const express = require('express');
const router = express.Router();
const voiceController = require('../controllers/voice.controller');
const authMiddleware = require('../middlewares/authMiddleware');
const {withGroq} = require('../services/groqSession');
const {randomUUID} = require('node:crypto');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const uploadDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir);
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    cb(null, 'audio-' + randomUUID() + '.webm');
  }
});

const upload = multer({ storage: storage });

// @route   POST /api/voice/transcribe
router.post('/transcribe', authMiddleware, withGroq('audio'), upload.single('audio'), voiceController.transcribeAudio);

module.exports = router;
