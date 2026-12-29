const { current, providerError } = require('../services/groqSession');
const fs = require('fs');

const transcribeAudio = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No audio file provided" });
    }

    const {groq, model} = current();
    const transcription = await groq.audio.transcriptions.create({
      file: fs.createReadStream(req.file.path),
      model,
      response_format: "json",
      language: "en",
    });

    res.json({ text: transcription.text });
  } catch (error) {
    providerError(res, error);
  } finally {
    if (req.file) fs.unlink(req.file.path, () => {});
  }
};

module.exports = {
  transcribeAudio
};
